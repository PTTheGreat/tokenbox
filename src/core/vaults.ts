/**
 * The vaults an account has besides its first. Each has a random key of its own, which the first vault's key
 * encrypts, so the same touch opens all of them. docs/vaults.md has the format, and how sharing will build on it.
 */
import type { NewVault, VaultInfo } from "../shared/protocol";
import type { Api } from "./api";
import type { Cache, OtherMeta } from "./cache";
import { randomBytes, toB64Url, wipe } from "./encoding";
import { syncOnce } from "./sync";
import { Vault } from "./vault";

export type OtherVault = Vault<OtherMeta>;

export class Vaults {
  constructor(
    private api: Api,
    private cache: Cache,
    private first: Vault,
  ) {}

  /** As the server last told. Works offline. */
  async known(): Promise<VaultInfo[]> {
    return (await this.cache.readMeta())?.vaults ?? [];
  }

  /** Ask the server, and drop this device's copies of vaults that are gone. */
  async refresh(): Promise<VaultInfo[]> {
    return this.keep((await this.api.call<{ vaults: VaultInfo[] }>("GET", "/vaults")).vaults);
  }

  async create(): Promise<OtherVault> {
    const id = toB64Url(randomBytes(16));
    const rawKey = randomBytes(32);
    const body: NewVault = { id, keyWrap: await this.first.wrapKey(id, 1, rawKey) };
    wipe(rawKey);
    const { vaults } = await this.api.call<{ vaults: VaultInfo[] }>("POST", "/vaults", body);
    await this.keep(vaults);
    return this.open(vaults.find((v) => v.id === id)!);
  }

  async open(info: VaultInfo): Promise<OtherVault> {
    const cache = this.cache.other(info.id);
    if (!(await cache.readMeta())) await cache.writeMeta({ seq: 0 });
    const rawKey = await this.first.unwrapKey(info);
    try {
      return await Vault.open(cache, info.id, rawKey);
    } finally {
      wipe(rawKey);
    }
  }

  sync = (vault: OtherVault) => syncOnce(this.api, this.cache.other(vault.accountId), vault, vault.accountId);

  /** For good, on every device. Needs a passkey check from the last few minutes, like deleting the account. */
  async remove(id: string): Promise<VaultInfo[]> {
    return this.keep((await this.api.call<{ vaults: VaultInfo[] }>("DELETE", `/vaults/${id}`)).vaults);
  }

  private async keep(vaults: VaultInfo[]): Promise<VaultInfo[]> {
    const meta = await this.cache.readMeta();
    if (!meta) return vaults;
    await this.cache.writeMeta({ ...meta, vaults });
    for (const { id } of meta.vaults ?? []) if (!vaults.some((v) => v.id === id)) await this.cache.other(id).clear();
    return vaults;
  }
}
