import { collection, doc, getDoc, setDoc, updateDoc, deleteDoc, serverTimestamp, getDocs, query } from 'firebase/firestore';
import { db } from './firebase';

export type UserRole = 'super_admin' | 'admin' | 'sales_executive' | 'employee' | 'viewer';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  phoneNumber?: string;
  department?: string;
  createdAt?: any;
  updatedAt?: any;
  isActive?: boolean;
}

export const resolveDefaultUserIdentity = (
  emailRaw?: string | null,
  displayNameRaw?: string | null
): { defaultRole: UserRole; defaultName: string; isKnownSuperAdmin: boolean; isKnownAdmin: boolean; isKnownSalesExec: boolean } => {
  const email = (emailRaw || '').toLowerCase().trim();
  const name = (displayNameRaw || '').toLowerCase().trim();

  const isBhawna = email.includes('bhawna') || email.includes('bmethi') || name.includes('bhawna');
  const isAnshuman = email.includes('anshuman') || name.includes('anshuman');
  const isDeepak = email.includes('deepak') || name.includes('deepak');
  const isNidhi = email.includes('nidhi') || name.includes('nidhi');
  const isMahesh = email.includes('mahesh') || name.includes('mahesh');
  const isKhushboo = email.includes('khushboo') || email.includes('khushbu') || name.includes('khushboo') || name.includes('khushbu');
  const isAbhilasha = email.includes('abhilasha') || name.includes('abhilasha');

  const isKnownSuperAdmin =
    email === 'marketing.srkmodular@gmail.com' ||
    email === 'rathoresangeeta217@gmail.com' ||
    isBhawna ||
    isAnshuman ||
    isDeepak;

  const isKnownAdmin =
    isKnownSuperAdmin ||
    email === 'nidhi@srkmodular.com' ||
    isNidhi ||
    isMahesh;

  const isKnownSalesExec = !isKnownSuperAdmin && !isKnownAdmin && (isKhushboo || isAbhilasha);

  const defaultName = isBhawna
    ? 'Bhawna Khandelwal'
    : isAnshuman
    ? 'Anshuman Singh'
    : isDeepak
    ? 'Deepak Khandelwal'
    : isNidhi
    ? 'Nidhi Sharma'
    : isMahesh
    ? 'Mahesh'
    : isKhushboo
    ? 'Khushboo Modi'
    : isAbhilasha
    ? 'Abhilasha Verma'
    : 'SRK Administrator';

  const defaultRole: UserRole = isKnownSuperAdmin
    ? 'super_admin'
    : isKnownAdmin
    ? 'admin'
    : isKnownSalesExec
    ? 'sales_executive'
    : 'employee';

  return { defaultRole, defaultName, isKnownSuperAdmin, isKnownAdmin, isKnownSalesExec };
};

export const getUserProfile = async (uid: string): Promise<UserProfile | null> => {
  const docRef = doc(db, 'users', uid);
  const snap = await getDoc(docRef);
  if (snap.exists()) {
    const data = snap.data() as UserProfile;
    const { isKnownSuperAdmin, isKnownAdmin, isKnownSalesExec } = resolveDefaultUserIdentity(
      data.email,
      data.displayName
    );

    if (isKnownSuperAdmin && data.role !== 'super_admin') {
      data.role = 'super_admin';
      updateUserProfile(uid, { role: 'super_admin' }).catch(() => {});
    } else if (isKnownAdmin && data.role !== 'admin' && data.role !== 'super_admin') {
      data.role = 'admin';
      updateUserProfile(uid, { role: 'admin' }).catch(() => {});
    } else if (
      isKnownSalesExec &&
      data.role !== 'sales_executive' &&
      data.role !== 'admin' &&
      data.role !== 'super_admin'
    ) {
      data.role = 'sales_executive';
      updateUserProfile(uid, { role: 'sales_executive' }).catch(() => {});
    }

    return data;
  }
  return null;
};

export const createUserProfile = async (profile: UserProfile) => {
  const docRef = doc(db, 'users', profile.uid);
  await setDoc(docRef, {
    ...profile,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });
};

export const updateUserProfile = async (uid: string, data: Partial<UserProfile>) => {
  const docRef = doc(db, 'users', uid);
  await updateDoc(docRef, {
    ...data,
    updatedAt: serverTimestamp()
  });
};

export const deleteUserProfile = async (uid: string) => {
  const docRef = doc(db, 'users', uid);
  await deleteDoc(docRef);
};

export const getAllUsers = async (): Promise<UserProfile[]> => {
  const q = query(collection(db, 'users'));
  const snap = await getDocs(q);
  return snap.docs.map(doc => doc.data() as UserProfile);
};
