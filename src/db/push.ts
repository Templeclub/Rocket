// Rappel du dimanche en push web (Android, appli installée) : abonnement du téléphone auprès de la fonction /api/push.
// Même accès que la sauvegarde en ligne (phrase secrète). Le serveur ne garde que l'adresse de notification ;
// la notification arrive vide et le texte est composé sur le téléphone (public/push-sw.js).

import { authToken, CloudError } from './cloud';
import { db, type AsceseDB } from './db';

const API = '/api/push';

export type PushSupport = 'ok' | 'unsupported' | 'denied';

export function pushSupport(): PushSupport {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  return Notification.permission === 'denied' ? 'denied' : 'ok';
}

async function call<T>(action: string, passphrase: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API}?action=${action}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json', 'x-ascese-auth': await authToken(passphrase) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new CloudError('Pas de connexion réseau.', 'offline');
  }
  if (!(res.headers.get('content-type') ?? '').includes('application/json')) throw new CloudError('La fonction de notification n’est pas déployée à cette adresse.', 'no_function');
  const data = await res.json();
  if (res.status === 401) throw new CloudError('Le serveur ne reconnaît pas la phrase secrète de la sauvegarde.', 'bad_passphrase');
  if (res.status === 503) throw new CloudError('Sauvegarde en ligne non configurée sur Netlify (variable ASCESE_BACKUP_KEY).', 'not_configured');
  if (!res.ok) throw new CloudError(data.error === 'bad_subscription' ? 'Abonnement refusé.' : `Erreur ${res.status}`, data.error);
  return data as T;
}

async function passphrase(d: AsceseDB): Promise<string> {
  const c = await d.cloud.get('cloud');
  if (!c?.passphrase) throw new CloudError('Active d’abord la sauvegarde en ligne (Paramètres → Sauvegarde) : le rappel utilise le même accès.', 'no_cloud');
  return c.passphrase;
}

function b64urlToBytes(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (pushSupport() === 'unsupported') return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) ?? null;
}

/** Demande l'autorisation, abonne le téléphone et l'enregistre auprès de la fonction. */
export async function enableWeeklyPush(d: AsceseDB = db): Promise<void> {
  const phrase = await passphrase(d);
  if (pushSupport() === 'unsupported') throw new CloudError('Ce navigateur ne reçoit pas de notifications. Installe l’appli sur l’écran d’accueil.', 'unsupported');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new CloudError('Notifications refusées : tu peux les autoriser dans les réglages du téléphone.', 'denied');
  const { publicKey } = await call<{ publicKey: string }>('key', phrase);
  const reg = await navigator.serviceWorker.ready;
  const existing = await reg.pushManager.getSubscription();
  const sub = existing ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64urlToBytes(publicKey) }));
  await call('subscribe', phrase, { subscription: { endpoint: sub.endpoint }, sessions: sessionPushWanted() });
}

const SESSIONS_KEY = 'ascese-push-seances';
/** Notification aussi après une séance récupérée (14 h et 23 h) : oui par défaut. */
export const sessionPushWanted = () => localStorage.getItem(SESSIONS_KEY) !== '0';

export async function setSessionPush(on: boolean, d: AsceseDB = db): Promise<void> {
  localStorage.setItem(SESSIONS_KEY, on ? '1' : '0');
  const sub = await currentSubscription();
  if (sub) await call('subscribe', await passphrase(d), { subscription: { endpoint: sub.endpoint }, sessions: on });
}

export async function disableWeeklyPush(d: AsceseDB = db): Promise<void> {
  const sub = await currentSubscription();
  if (!sub) return;
  const c = await d.cloud.get('cloud');
  if (c?.passphrase) {
    try {
      await call('unsubscribe', c.passphrase, { subscription: { endpoint: sub.endpoint } });
    } catch {
      /* hors ligne : l'abonnement sera oublié par le serveur au prochain envoi refusé */
    }
  }
  await sub.unsubscribe();
}

export async function testPush(d: AsceseDB = db): Promise<void> {
  const sub = await currentSubscription();
  if (!sub) throw new CloudError('Rappel non activé sur ce téléphone.', 'no_sub');
  await call('test', await passphrase(d), { subscription: { endpoint: sub.endpoint } });
}
