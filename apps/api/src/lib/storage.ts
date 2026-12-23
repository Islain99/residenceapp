// Stockage des fichiers : formations (documents, audios, vidéos) et exports
// d'une résidence (lib/residence-export/).
//
// Les fichiers ne passent jamais par l'API ni par Vercel (limite de taille
// des requêtes relayées) : l'API délivre des adresses signées, de courte
// durée, et le navigateur envoie (PUT) ou lit (GET, avec Range pour avancer
// dans une vidéo) directement dans le stockage.
//
//   s3    : bucket compatible S3. Adresses présignées (SigV4).
//   local : dossier sur le disque, servi par l'API (routes/storage-local.ts)
//           avec un jeton signé (HMAC). Pour le développement et les tests.
//
// Après l'envoi, l'API vérifie l'objet (taille, premiers octets) avant de le
// rendre visible (routes/trainings.ts).
import { createHmac, timingSafeEqual } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, mkdir, open, rm, stat } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import type { Readable } from 'node:stream';
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { Config } from '../config.js';

export interface UploadTarget {
  method: 'PUT';
  url: string;
  headers: Record<string, string>;
  expiresAt: string;
}

export interface DownloadOptions {
  fileName: string;
  contentType: string;
  inline: boolean;            // affiché dans la page (PDF, audio, vidéo) ou téléchargé
  expiresInSeconds: number;
}

export interface Storage {
  readonly driver: 'local' | 's3';
  uploadTarget(key: string, contentType: string, size: number): Promise<UploadTarget>;
  downloadUrl(key: string, options: DownloadOptions): Promise<string>;
  size(key: string): Promise<number | null>;             // null : objet absent
  readStart(key: string, bytes: number): Promise<Buffer>;
  // Fichiers écrits et lus par l'API elle-même (export d'une résidence)
  read(key: string): Promise<AsyncIterable<Uint8Array> | null>;   // null si l'objet est absent
  writeFile(key: string, path: string, contentType: string): Promise<void>;
  remove(key: string): Promise<void>;                    // sans erreur si l'objet est absent
}

const UPLOAD_SECONDS = 60 * 60;      // envoi d'un gros fichier sur un réseau lent

// En-tête Content-Disposition (nom de fichier accentué compris)
export function contentDisposition(fileName: string, inline: boolean): string {
  const ascii = fileName.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]|["\\]/g, '_');
  return `${inline ? 'inline' : 'attachment'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

// ---------------------------------------------------------------------
// S3
// ---------------------------------------------------------------------
class S3Storage implements Storage {
  readonly driver = 's3' as const;
  private client: S3Client;
  private bucket: string;

  constructor(config: Config) {
    this.bucket = config.S3_BUCKET!;
    this.client = new S3Client({
      region: config.S3_REGION,
      ...(config.S3_ENDPOINT ? { endpoint: config.S3_ENDPOINT } : {}),
      forcePathStyle: config.S3_FORCE_PATH_STYLE,
      credentials: { accessKeyId: config.S3_ACCESS_KEY_ID!, secretAccessKey: config.S3_SECRET_ACCESS_KEY! },
      // Pas de somme de contrôle imposée dans l'adresse présignée (le
      // navigateur envoie le fichier tel quel ; R2 et MinIO la refusent)
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
  }

  async uploadTarget(key: string, contentType: string, size: number): Promise<UploadTarget> {
    const url = await getSignedUrl(this.client, new PutObjectCommand({
      Bucket: this.bucket, Key: key, ContentType: contentType, ContentLength: size,
    }), { expiresIn: UPLOAD_SECONDS, signableHeaders: new Set(['content-type']) });
    return {
      method: 'PUT', url, headers: { 'content-type': contentType },
      expiresAt: new Date(Date.now() + UPLOAD_SECONDS * 1000).toISOString(),
    };
  }

  downloadUrl(key: string, o: DownloadOptions): Promise<string> {
    return getSignedUrl(this.client, new GetObjectCommand({
      Bucket: this.bucket, Key: key,
      ResponseContentType: o.contentType,
      ResponseContentDisposition: contentDisposition(o.fileName, o.inline),
    }), { expiresIn: o.expiresInSeconds });
  }

  async size(key: string): Promise<number | null> {
    try {
      const head = await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return head.ContentLength ?? null;
    } catch (err) {
      if ((err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404) return null;
      throw err;
    }
  }

  async readStart(key: string, bytes: number): Promise<Buffer> {
    const res = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key, Range: `bytes=0-${bytes - 1}` }));
    return Buffer.from(await res.Body!.transformToByteArray());
  }

  async read(key: string): Promise<AsyncIterable<Uint8Array> | null> {
    try {
      const res = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
      return res.Body as Readable;
    } catch (err) {
      if ((err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404) return null;
      throw err;
    }
  }

  async writeFile(key: string, path: string, contentType: string): Promise<void> {
    await this.client.send(new PutObjectCommand({
      Bucket: this.bucket, Key: key, ContentType: contentType,
      ContentLength: (await stat(path)).size, Body: createReadStream(path),
    }));
  }

  async remove(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
}

// ---------------------------------------------------------------------
// Local : jetons signés, servis par routes/storage-local.ts
// ---------------------------------------------------------------------
export interface LocalToken {
  op: 'put' | 'get';
  key: string;
  ct: string;           // type du contenu
  size?: number;        // envoi : taille annoncée (exacte)
  fn?: string;          // lecture : nom de fichier
  inl?: boolean;        // lecture : affiché dans la page
  exp: number;          // secondes depuis 1970
}

export class LocalStorage implements Storage {
  readonly driver = 'local' as const;
  readonly root: string;

  constructor(dir: string, private secret: string) {
    this.root = resolve(dir);
  }

  sign(token: LocalToken): string {
    const body = Buffer.from(JSON.stringify(token)).toString('base64url');
    const mac = createHmac('sha256', this.secret).update(`storage:${body}`).digest('base64url');
    return `${body}.${mac}`;
  }

  verify(value: string, op: LocalToken['op']): LocalToken | null {
    const [body, mac] = value.split('.');
    if (!body || !mac) return null;
    const expected = createHmac('sha256', this.secret).update(`storage:${body}`).digest();
    const given = Buffer.from(mac, 'base64url');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    try {
      const token = JSON.parse(Buffer.from(body, 'base64url').toString()) as LocalToken;
      return token.op === op && token.exp > Date.now() / 1000 ? token : null;
    } catch {
      return null;
    }
  }

  // Chemin sur le disque ; jamais en dehors du dossier
  path(key: string): string {
    const full = resolve(join(this.root, key));
    if (!full.startsWith(this.root + sep)) throw new Error('clé de stockage invalide');
    return full;
  }

  async prepare(key: string) {
    await mkdir(dirname(this.path(key)), { recursive: true });
  }

  async uploadTarget(key: string, contentType: string, size: number): Promise<UploadTarget> {
    const exp = Math.floor(Date.now() / 1000) + UPLOAD_SECONDS;
    return {
      method: 'PUT',
      url: `/api/storage/local?t=${this.sign({ op: 'put', key, ct: contentType, size, exp })}`,
      headers: { 'content-type': contentType },
      expiresAt: new Date(exp * 1000).toISOString(),
    };
  }

  async downloadUrl(key: string, o: DownloadOptions): Promise<string> {
    const exp = Math.floor(Date.now() / 1000) + o.expiresInSeconds;
    return `/api/storage/local?t=${this.sign({ op: 'get', key, ct: o.contentType, fn: o.fileName, inl: o.inline, exp })}`;
  }

  async size(key: string): Promise<number | null> {
    try {
      return (await stat(this.path(key))).size;
    } catch {
      return null;
    }
  }

  async readStart(key: string, bytes: number): Promise<Buffer> {
    const handle = await open(this.path(key), 'r');
    try {
      const buffer = Buffer.alloc(bytes);
      const { bytesRead } = await handle.read(buffer, 0, bytes, 0);
      return buffer.subarray(0, bytesRead);
    } finally {
      await handle.close();
    }
  }

  async read(key: string): Promise<AsyncIterable<Uint8Array> | null> {
    try {
      return (await open(this.path(key), 'r')).createReadStream();
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw err;
    }
  }

  async writeFile(key: string, path: string): Promise<void> {
    await this.prepare(key);
    await copyFile(path, this.path(key));
  }

  async remove(key: string): Promise<void> {
    await rm(this.path(key), { force: true });
  }
}

export function storageFromConfig(config: Config): Storage {
  return config.STORAGE_DRIVER === 's3'
    ? new S3Storage(config)
    : new LocalStorage(config.STORAGE_LOCAL_DIR, config.JWT_SECRET);
}
