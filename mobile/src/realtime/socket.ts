import { io, Socket } from 'socket.io-client';
import { getAccessToken } from '../api/client';
import { SOCKET_URL } from '../config';

let socket: Socket | null = null;

/**
 * Connexion unique à l'API (WebSocket). `auth` est une FONCTION : à chaque reconnexion le token courant est relu,
 * donc un token renouvelé est pris en compte sans recréer le socket.
 * Le serveur déduit les "salles" (entreprise, magasin, rayon) du profil : l'app ne les choisit pas.
 */
export function connectSocket(): Socket {
  if (!socket) {
    socket = io(SOCKET_URL, {
      transports: ['websocket'],
      autoConnect: false,
      reconnection: true,
      reconnectionDelayMax: 15_000, // économie de batterie quand le réseau est coupé
      auth: (cb) => cb({ token: getAccessToken() }),
    });
  }
  socket.connect(); // sans effet s'il est déjà connecté
  return socket;
}

export const getSocket = () => socket;

/** Mise en pause (app en arrière-plan) : on garde les abonnements, on coupe seulement la connexion. */
export const pauseSocket = () => { socket?.disconnect(); };

/** Fermeture définitive (déconnexion de l'utilisateur) : plus aucun écouteur ni jeton conservé. */
export function closeSocket() {
  socket?.removeAllListeners();
  socket?.disconnect();
  socket = null;
}
