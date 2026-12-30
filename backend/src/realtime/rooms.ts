/**
 * Noms des salles Socket.io. TOUS contiennent le company_id : même par erreur de code, une diffusion
 * ne peut pas atteindre une autre entreprise. Les clients ne choisissent JAMAIS leurs salles
 * (sauf "post", validée côté serveur) : elles sont déduites de leur profil en base à la connexion.
 */
export const room = {
  user: (c: string, u: string) => `u:${c}:${u}`,          // tous les appareils d'un employé
  company: (c: string) => `c:${c}`,                       // toute l'entreprise
  hr: (c: string) => `h:${c}`,                            // Admins RH (voient toutes les publications)
  store: (c: string, s: string) => `s:${c}:${s}`,         // un magasin
  managers: (c: string, s: string) => `m:${c}:${s}`,      // managers d'un magasin
  departmentManagers: (c: string, d: string) => `dm:${c}:${d}`, // manager(s) d'un rayon
  department: (c: string, d: string) => `d:${c}:${d}`,    // un rayon
  post: (c: string, p: string) => `p:${c}:${p}`,          // fenêtre de commentaires ouverte sur un post
};
