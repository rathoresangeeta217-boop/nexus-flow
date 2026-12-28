import adminUsersHandler from './_adminUsers.js';
import challanApprovalHandler from './_challanApproval.js';
import quoteRequestHandler from './_quoteRequest.js';
import vendorQuoteHandler from './_vendorQuote.js';
import cspReportHandler from './_cspReport.js';

export default async function handler(req: any, res: any) {
  const route = String(req?.query?.route || '').trim().toLowerCase();

  switch (route) {
    case 'admin-users':
      return adminUsersHandler(req, res);
    case 'challan-approval':
      return challanApprovalHandler(req, res);
    case 'quote-request':
      return quoteRequestHandler(req, res);
    case 'vendor-quote':
      return vendorQuoteHandler(req, res);
    case 'csp-report':
      return cspReportHandler(req, res);
    default:
      res.setHeader('Cache-Control', 'no-store');
      return res.status(404).json({ error: 'Route not found' });
  }
}
