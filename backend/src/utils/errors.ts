export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string, // code machine, exploité par l'app mobile (ex: forcer la déconnexion)
    message: string,
    public readonly details?: unknown, // ex: rapport d'erreurs d'un import CSV
  ) {
    super(message);
  }
}
