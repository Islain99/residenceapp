// Écriture du fichier ZIP de l'export : chiffré en AES-256 (format WinZip,
// ouvert par 7-Zip, Keka, WinRAR), en flux vers un fichier temporaire. Chaque
// fichier est inscrit à l'inventaire avec sa taille et son empreinte SHA-256.
//
// Un ZIP chiffré laisse voir les NOMS de ses fichiers : ils ne contiennent
// donc jamais le nom d'une personne (residents/0001/dossier.pdf).
import { createHash } from 'node:crypto';
import { open, type FileHandle } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { configure, Uint8ArrayReader, ZipWriter } from '@zip.js/zip.js';

configure({ useWebWorkers: false });

// Limite d'un envoi simple vers S3 (5 Go) et d'un ZIP sans extension ZIP64 (4 Go)
export const MAX_ARCHIVE_BYTES = 4_000_000_000;
export class ArchiveTooLarge extends Error {}

export interface InventoryLine { name: string; size: number; sha256: string }

export class Archive {
  readonly inventory: InventoryLine[] = [];
  private hash = createHash('sha256');
  private written = 0;
  private zip: ZipWriter<unknown>;

  private constructor(private file: FileHandle, password: string, private onEntry: () => Promise<void>) {
    this.zip = new ZipWriter(new WritableStream<Uint8Array>({
      write: async (chunk) => {
        this.written += chunk.length;
        if (this.written > MAX_ARCHIVE_BYTES) throw new ArchiveTooLarge('export trop volumineux');
        this.hash.update(chunk);
        await this.file.write(chunk);
      },
    }), { password, encryptionStrength: 3, useUnicodeFileNames: true });
  }

  // onEntry : appelé avant chaque fichier (signe de vie, arrêt demandé)
  static async create(path: string, password: string, onEntry: () => Promise<void>): Promise<Archive> {
    return new Archive(await open(path, 'wx', 0o600), password, onEntry);
  }

  // compress : false pour ce qui l'est déjà (image, vidéo)
  async add(name: string, content: Uint8Array | string | AsyncIterable<Uint8Array | string>, compress = true): Promise<void> {
    await this.onEntry();
    const options = { level: compress ? 6 : 0 };
    if (typeof content === 'string' || content instanceof Uint8Array) {
      const bytes = typeof content === 'string' ? Buffer.from(content) : content;
      await this.zip.add(name, new Uint8ArrayReader(bytes), options);
      this.inventory.push({ name, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
      return;
    }
    const hash = createHash('sha256');
    let size = 0;
    const counted = async function* () {
      for await (const part of content) {
        const bytes = typeof part === 'string' ? Buffer.from(part) : part;
        hash.update(bytes);
        size += bytes.length;
        yield new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      }
    };
    await this.zip.add(name, Readable.toWeb(Readable.from(counted(), { objectMode: false })) as ReadableStream<Uint8Array>, options);
    this.inventory.push({ name, size, sha256: hash.digest('hex') });
  }

  async close(): Promise<{ size: number; sha256: string }> {
    await this.zip.close();
    await this.file.close();
    return { size: this.written, sha256: this.hash.digest('hex') };
  }

  // Après une erreur : libère le fichier temporaire
  async abort(): Promise<void> {
    await this.file.close().catch(() => undefined);
  }
}
