import { FieldValue } from 'firebase-admin/firestore';
import { getAdminFirestore } from './_firebaseAdmin.js';
import { ADMIN_ROLES, verifyRequestAuth } from './_auth.js';
import { isValidFirestoreDocId } from './_firestoreRest.js';

const ALLOWED_STATUSES = new Set(['Approved', 'Rejected']);

async function findOrderDoc(orderIdOrDocId: string) {
  const db = getAdminFirestore();
  if (isValidFirestoreDocId(orderIdOrDocId)) {
    const direct = await db.collection('orders').doc(orderIdOrDocId).get();
    if (direct.exists) return direct;
  }
  const byId = await db.collection('orders').where('id', '==', orderIdOrDocId).limit(1).get();
  if (!byId.empty) return byId.docs[0];
  return null;
}

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'private, no-store');

  const authResult = await verifyRequestAuth(req, { allowedRoles: ADMIN_ROLES });
  if (!authResult.ok) {
    return res.status(authResult.status).json({ error: authResult.error });
  }
  const actor = authResult.user;

  try {
    if (req.method === 'GET') {
      const rawOrderId = Array.isArray(req.query?.orderId) ? req.query.orderId[0] : req.query?.orderId;
      const orderId = typeof rawOrderId === 'string' ? rawOrderId.trim() : '';
      if (!orderId || orderId.length > 128) {
        return res.status(400).json({ error: 'Valid orderId is required.' });
      }

      const snap = await findOrderDoc(orderId);
      if (!snap) {
        return res.status(404).json({ error: 'Order not found.' });
      }
      const data = snap.data() || {};
      return res.status(200).json({
        order: {
          docId: snap.id,
          id: data.id || snap.id,
          customer: data.customer || '',
          status: data.status || '',
          details: {
            mobileNumber: data.details?.mobileNumber || '',
            challanApprovalStatus: data.details?.challanApprovalStatus || null,
            challanPendingReason: data.details?.challanPendingReason || '',
            challanPartialSummary: data.details?.challanPartialSummary || null,
            products: Array.isArray(data.details?.products) ? data.details.products : [],
          },
        },
      });
    }

    if (req.method === 'POST') {
      const { orderId, status } = req.body || {};
      const cleanOrderId = typeof orderId === 'string' ? orderId.trim() : '';
      if (!cleanOrderId || cleanOrderId.length > 128) {
        return res.status(400).json({ error: 'Valid orderId is required.' });
      }
      if (typeof status !== 'string' || !ALLOWED_STATUSES.has(status)) {
        return res.status(400).json({ error: 'Status must be Approved or Rejected.' });
      }

      const snap = await findOrderDoc(cleanOrderId);
      if (!snap) {
        return res.status(404).json({ error: 'Order not found.' });
      }

      await snap.ref.update({
        'details.challanApprovalStatus': status,
        'details.challanApprovedBy': actor.email || actor.uid,
        'details.challanApprovedByUid': actor.uid,
        'details.challanApprovedAt': new Date().toISOString(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      return res.status(200).json({
        success: true,
        orderId: snap.id,
        status,
        approvedBy: actor.email || actor.uid,
      });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err: any) {
    console.error('[api/orders/challan-approval] Error:', err?.message || err);
    return res.status(500).json({ error: 'Challan approval action failed.' });
  }
}
