import { asyncHandler } from '../utils/asyncHandler';
import { exportAuditCsv, listAuditLogs } from '../services/audit.service';
import { auditQuerySchema } from '../validators/audit.validator';

export const list = asyncHandler(async (req, res) => {
  const q = auditQuerySchema.parse(req.query);
  if (q.format === 'csv') {
    res
      .type('text/csv; charset=utf-8')
      .set('Content-Disposition', 'attachment; filename="journal-audit.csv"')
      .set('Cache-Control', 'no-store')
      .send(await exportAuditCsv(req.auth!, q));
    return;
  }
  res.json(await listAuditLogs(req.auth!, q));
});
