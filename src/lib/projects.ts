import { collection, addDoc, getDocs, orderBy, query, serverTimestamp, doc, updateDoc, limit } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { db, auth } from './firebase';
import { fetchServerCachedCollection, invalidateServerCollectionCache } from './cachedCollectionApi';

export interface Project {
  id: string;
  docId?: string;
  name: string;
  customerName?: string;
  orderNo?: string;
  isOrderProject?: boolean;
  createdAt: any;
}

const getProjectsCollection = () => collection(db, 'projects');

const PROJECTS_CACHE_TTL_MS = 10 * 60 * 1000;
const PROJECTS_QUERY_LIMIT = 500;
let projectsCache: Project[] | null = null;
let projectsLastFetchedAt = 0;
let projectsInFlight: Promise<Project[]> | null = null;
const projectListeners = new Set<(projects: Project[]) => void>();

function notifyProjectListeners(list: Project[]) {
  projectsCache = list;
  projectListeners.forEach((cb) => {
    try {
      cb(list);
    } catch {}
  });
}

async function fetchProjectsCached(force = false): Promise<Project[]> {
  const now = Date.now();
  if (!force && projectsCache && now - projectsLastFetchedAt < PROJECTS_CACHE_TTL_MS) {
    return projectsCache;
  }
  if (!force && projectsInFlight) return projectsInFlight;

  const run = (async (): Promise<Project[]> => {
    try {
      const serverRes = await fetchServerCachedCollection<Project>('projects', force);
      if (serverRes.ok) {
        if (!serverRes.stale) projectsLastFetchedAt = Date.now();
        notifyProjectListeners(serverRes.docs);
        return serverRes.docs;
      }
      if (serverRes.quotaExceeded) {
        return projectsCache || [];
      }
      const q = query(getProjectsCollection(), orderBy('createdAt', 'desc'), limit(PROJECTS_QUERY_LIMIT));
      const snapshot = await getDocs(q);
      const projects = snapshot.docs.map(d => ({
        ...d.data(),
        id: d.data().id || d.id,
        docId: d.id
      })) as Project[];
      if (!snapshot.empty || !snapshot.metadata.fromCache) {
        projectsLastFetchedAt = Date.now();
        notifyProjectListeners(projects);
      }
      return projectsCache || projects;
    } catch (error) {
      console.warn("Error fetching projects:", error);
      return projectsCache || [];
    }
  })();

  projectsInFlight = run;
  try {
    return await run;
  } finally {
    if (projectsInFlight === run) projectsInFlight = null;
  }
}

export const saveProject = async (projectData: Partial<Project>) => {
  const finalData = Object.fromEntries(
    Object.entries(projectData).filter(([k, v]) => v !== undefined && k !== 'docId')
  );

  if (projectData.docId) {
    const docRef = doc(db, 'projects', projectData.docId);
    await updateDoc(docRef, finalData);
    const list = projectsCache ? [...projectsCache] : [];
    const idx = list.findIndex(p => p.docId === projectData.docId);
    if (idx >= 0) {
      list[idx] = { ...list[idx], ...finalData, docId: projectData.docId };
      notifyProjectListeners(list);
    }
    invalidateServerCollectionCache('projects');
    return projectData.docId;
  }

  const docRef = await addDoc(getProjectsCollection(), {
    ...finalData,
    createdAt: serverTimestamp()
  });
  const created = {
    ...finalData,
    id: (finalData.id as string) || docRef.id,
    docId: docRef.id,
    createdAt: new Date().toISOString()
  } as Project;
  notifyProjectListeners([created, ...(projectsCache || [])]);
  invalidateServerCollectionCache('projects');
  return docRef.id;
};

export const subscribeToProjects = (callback: (projects: Project[]) => void) => {
  let active = true;
  projectListeners.add(callback);

  if (projectsCache) {
    callback(projectsCache);
  }

  const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
    if (!active) return;
    if (user) {
      void fetchProjectsCached(false).then((list) => {
        if (active) callback(list);
      });
    } else {
      callback([]);
    }
  });

  return () => {
    active = false;
    projectListeners.delete(callback);
    unsubscribeAuth();
  };
};
