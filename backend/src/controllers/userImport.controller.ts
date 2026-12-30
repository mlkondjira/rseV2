import { asyncHandler } from '../utils/asyncHandler';
import { AppError } from '../utils/errors';
import { importUsers } from '../services/userImport.service';
import { importQuerySchema } from '../validators/user.validator';
import { csvCell } from '../utils/csv';

function credentialsToCsv(rows: Array<{ employeeNumber: string; firstName: string; lastName: string; temporaryPassword: string }>) {
  const lines = ['matricule;prenom;nom;mot_de_passe_temporaire'];
  rows.forEach((r) => lines.push([r.employeeNumber, r.firstName, r.lastName, r.temporaryPassword].map(csvCell).join(';')));
  return `\uFEFF${lines.join('\r\n')}\r\n`; // BOM : Excel affiche correctement les accents
}

export const importUsersController = asyncHandler(async (req, res) => {
  if (typeof req.body !== 'string' || !req.body.trim()) {
    throw new AppError(400, 'INVALID_CSV', 'Corps CSV requis (en-tête Content-Type: text/csv).');
  }
  const query = importQuerySchema.parse(req.query);
  const result = await importUsers(req.auth!, req.body, query);

  res.set('Cache-Control', 'no-store'); // contient des mots de passe temporaires
  if (!result.dryRun && query.format === 'csv') {
    res
      .type('text/csv; charset=utf-8')
      .set('Content-Disposition', 'attachment; filename="identifiants-employes.csv"')
      .send(credentialsToCsv(result.credentials));
    return;
  }
  res.status(result.dryRun ? 200 : 201).json(result);
});
