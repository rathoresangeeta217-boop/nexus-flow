import adminUsersHandler from './_adminUsers';
import challanApprovalHandler from './_challanApproval';
import quoteRequestHandler from './_quoteRequest';
import vendorQuoteHandler from './_vendorQuote';
import cspReportHandler from './_cspReport';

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
