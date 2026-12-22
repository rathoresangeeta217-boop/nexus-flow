import {
  collection,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  deleteField,
  serverTimestamp,
  getDocs,
  query,
  onSnapshot,
} from 'firebase/firestore';
import { db } from './firebase';
import { TabName } from '../types';

export type UserRole = 'super_admin' | 'admin' | 'sales_executive' | 'employee' | 'viewer';

export type PortalTabName = Exclude<TabName, 'Storefront'>;

export interface PortalTabDefinition {
  name: PortalTabName;
  label: string;
  section: 'Operations' | 'Analytics';
  description: string;
}

export const PORTAL_TAB_DEFINITIONS: PortalTabDefinition[] = [
  { name: 'Orders', label: 'Orders', section: 'Operations', description: 'Customer orders & tracking' },
  { name: 'Purchase', label: 'Purchase', section: 'Operations', description: 'Vendor RFQs & purchases' },
  { name: 'Inventory', label: 'Inventory', section: 'Operations', description: 'Stock levels & warehouse' },
  { name: 'Products', label: 'Products', section: 'Operations', description: 'Product catalog & specs' },
  { name: 'Quotations', label: 'Quotations', section: 'Operations', description: 'Quotes, PI, Invoices & checklists' },
  { name: 'Showroom', label: 'Showroom', section: 'Operations', description: 'Showroom stock & QR scans' },
  { name: 'Production', label: 'Production', section: 'Operations', description: 'Manufacturing workflow' },
  { name: 'Dispatched', label: 'Dispatched', section: 'Operations', description: 'Challans & dispatch' },
  { name: 'Installation', label: 'Installation', section: 'Operations', description: 'Site installation tracking' },
  { name: 'Payments', label: 'Payments', section: 'Operations', description: 'Collections & payment ledger' },
  { name: 'Analytics', label: 'Analytics', section: 'Analytics', description: 'Reports & revenue insights' },
  { name: 'Users', label: 'Users', section: 'Analytics', description: 'User roles & tab permissions' },
];

export const ALL_PORTAL_TABS: PortalTabName[] = PORTAL_TAB_DEFINITIONS.map((t) => t.name);

const VALID_PORTAL_TAB_SET = new Set<string>(ALL_PORTAL_TABS);

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  allowedTabs?: PortalTabName[];
  phoneNumber?: string;
  department?: string;
  createdAt?: any;
  updatedAt?: any;
  isActive?: boolean;
}

export const getDefaultTabsForRole = (role?: UserRole): PortalTabName[] => {
  switch (role) {
    case 'super_admin':
      return [...ALL_PORTAL_TABS];
    case 'admin':
      return [
        'Orders',
        'Purchase',
        'Inventory',
        'Products',
        'Quotations',
        'Showroom',
        'Production',
        'Dispatched',
        'Installation',
        'Payments',
      ];
    case 'sales_executive':
      return ['Orders', 'Inventory', 'Showroom', 'Dispatched', 'Installation', 'Payments'];
    case 'employee':
    case 'viewer':
    default:
      return ['Inventory', 'Installation'];
  }
};

export const hasCustomTabPermissions = (profile?: UserProfile | null): boolean =>
  Boolean(profile && Array.isArray(profile.allowedTabs));

export const getEffectiveAllowedTabs = (profile?: UserProfile | null): PortalTabName[] => {
  if (!profile) return [];
  if (Array.isArray(profile.allowedTabs)) {
    const selected = new Set(profile.allowedTabs.filter((t) => VALID_PORTAL_TAB_SET.has(t)));
    return ALL_PORTAL_TABS.filter((t) => selected.has(t));
  }
  return getDefaultTabsForRole(profile.role);
};

export const canAccessTab = (profile: UserProfile | null | undefined, tab: TabName): boolean => {
  if (tab === 'Storefront') return true;
  if (!profile) return false;
  return getEffectiveAllowedTabs(profile).includes(tab as PortalTabName);
};

export const getFirstAllowedTab = (profile?: UserProfile | null): PortalTabName | null => {
  const tabs = getEffectiveAllowedTabs(profile);
  return tabs.length > 0 ? tabs[0] : null;
};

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

const normalizeResolvedProfile = (uid: string, rawData: UserProfile): UserProfile => {
  const data: UserProfile = { ...rawData, uid: rawData.uid || uid };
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
};

export const getUserProfile = async (uid: string): Promise<UserProfile | null> => {
  const docRef = doc(db, 'users', uid);
  const snap = await getDoc(docRef);
  if (snap.exists()) {
    return normalizeResolvedProfile(uid, snap.data() as UserProfile);
  }
  return null;
};

export const subscribeToUserProfile = (
  uid: string,
  onUpdate: (profile: UserProfile | null) => void
) => {
  const docRef = doc(db, 'users', uid);
  return onSnapshot(
    docRef,
    (snap) => {
      if (snap.exists()) {
        onUpdate(normalizeResolvedProfile(uid, snap.data() as UserProfile));
      } else {
        onUpdate(null);
      }
    },
    (err) => {
      console.warn('User profile listener error:', err);
    }
  );
};

export const createUserProfile = async (profile: UserProfile) => {
  const docRef = doc(db, 'users', profile.uid);
  await setDoc(docRef, {
    ...profile,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
};

export const updateUserProfile = async (uid: string, data: Partial<UserProfile>) => {
  const docRef = doc(db, 'users', uid);
  await updateDoc(docRef, {
    ...data,
    updatedAt: serverTimestamp(),
  });
};

export const updateUserAllowedTabs = async (
  uid: string,
  allowedTabs: PortalTabName[] | null
) => {
  const docRef = doc(db, 'users', uid);
  if (allowedTabs === null) {
    await updateDoc(docRef, {
      allowedTabs: deleteField(),
      updatedAt: serverTimestamp(),
    });
    return;
  }

  const sanitized = ALL_PORTAL_TABS.filter((tab) => allowedTabs.includes(tab));
  await updateDoc(docRef, {
    allowedTabs: sanitized,
    updatedAt: serverTimestamp(),
  });
};

export const deleteUserProfile = async (uid: string) => {
  const docRef = doc(db, 'users', uid);
  await deleteDoc(docRef);
};

export const getAllUsers = async (): Promise<UserProfile[]> => {
  const q = query(collection(db, 'users'));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ ...(d.data() as UserProfile), uid: (d.data() as UserProfile).uid || d.id }));
};
