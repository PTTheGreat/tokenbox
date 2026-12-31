import { describe, expect, it } from "vitest";
import { MemoryStorage } from "../src/core/storage";
import { Vault, WrongPasswordError, blankItem } from "../src/core/vault";
import { analyze, passwordScore } from "../src/core/health";

// Low-cost KDF so the suite stays fast. Production uses 64 MiB / t=3.
const FAST = { m: 1024, t: 1, p: 1 };

async function fresh() {
  const storage = new MemoryStorage();
  const { vault, recoveryKey } = await Vault.create(storage, "correct horse battery", FAST);
  return { storage, vault, recoveryKey };
}

describe("vault", () => {
  it("stores nothing in plaintext", async () => {
    const { storage, vault } = await fresh();
    await vault.save(blankItem({ title: "My OpenAI key", secret: "sk-proj-SUPERSECRET123456789012345", purpose: "blog bot" }));
    const dump = JSON.stringify({ h: storage.header, r: [...storage.records.values()] });
    expect(dump).not.toContain("SUPERSECRET");
    expect(dump).not.toContain("My OpenAI key");
    expect(dump).not.toContain("blog bot");
  });

  it("round-trips items through lock/unlock", async () => {
    const { storage, vault } = await fresh();
    const it1 = await vault.save(blankItem({ title: "A", secret: "s1" }));
    vault.lock();
    expect(() => vault.list()).toThrow();
    const v2 = await Vault.unlock(storage, "correct horse battery");
    expect(v2.get(it1.id)?.secret).toBe("s1");
  });

  it("rejects a wrong password", async () => {
    const { storage } = await fresh();
    await expect(Vault.unlock(storage, "nope nope nope")).rejects.toBeInstanceOf(WrongPasswordError);
  });

  it("recovers with the recovery key and sets a new password", async () => {
    const { storage, vault, recoveryKey } = await fresh();
    await vault.save(blankItem({ title: "A", secret: "s1" }));
    expect(recoveryKey).toMatch(/^TBX(-[A-Z2-7]{4}){8}$/);
    const v2 = await Vault.recover(storage, recoveryKey.toLowerCase().replace(/-/g, " "), "brand new password!");
    expect(v2.list()[0].secret).toBe("s1");
    await expect(Vault.unlock(storage, "correct horse battery")).rejects.toBeInstanceOf(WrongPasswordError);
    expect((await Vault.unlock(storage, "brand new password!")).list()).toHaveLength(1);
  });

  it("rejects a wrong recovery key", async () => {
    const { storage } = await fresh();
    await expect(Vault.recover(storage, "TBX-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA", "x")).rejects.toBeInstanceOf(WrongPasswordError);
  });

  it("changes the master password", async () => {
    const { storage, vault } = await fresh();
    await vault.save(blankItem({ secret: "s" }));
    await vault.changePassword("correct horse battery", "another long password");
    await expect(Vault.unlock(storage, "correct horse battery")).rejects.toThrow();
    expect((await Vault.unlock(storage, "another long password")).list()).toHaveLength(1);
  });

  it("detects swapped ciphertexts (AAD binds records to their id)", async () => {
    const { storage, vault } = await fresh();
    const a = await vault.save(blankItem({ secret: "a" }));
    const b = await vault.save(blankItem({ secret: "b" }));
    const ra = storage.records.get(a.id)!;
    const rb = storage.records.get(b.id)!;
    storage.records.set(a.id, { ...rb, id: a.id });
    storage.records.set(b.id, { ...ra, id: b.id });
    const v2 = await Vault.unlock(storage, "correct horse battery");
    expect(v2.list()).toHaveLength(0);
  });

  it("keeps rotation history when a secret changes", async () => {
    const { vault } = await fresh();
    const it1 = await vault.save(blankItem({ secret: "old" }));
    const it2 = await vault.save({ ...it1, secret: "new" });
    expect(it2.history[0].secret).toBe("old");
  });

  it("merges an encrypted backup from another vault", async () => {
    const a = await fresh();
    await a.vault.save(blankItem({ title: "from A", secret: "x" }));
    const backup = JSON.parse(JSON.stringify(await a.vault.exportBackup()));
    const b = new MemoryStorage();
    const { vault: vb } = await Vault.create(b, "other password 123", FAST);
    await expect(vb.importBackup(backup, "wrong")).rejects.toThrow();
    const res = await vb.importBackup(backup, "correct horse battery");
    expect(res.added).toBe(1);
    expect(vb.list()[0].title).toBe("from A");
    // re-encrypted under B's key: unlockable with B's password only
    expect((await Vault.unlock(b, "other password 123")).list()[0].secret).toBe("x");
  });

  it("persists encrypted settings", async () => {
    const { storage, vault } = await fresh();
    await vault.saveSettings({ ...vault.settings, autoLockMinutes: 15 });
    expect((await Vault.unlock(storage, "correct horse battery")).settings.autoLockMinutes).toBe(15);
  });
});

describe("health", () => {
  it("flags duplicates, expiry and missing purpose", async () => {
    const now = Date.parse("2026-06-01T00:00:00Z");
    const issues = await analyze(
      [
        blankItem({ id: "1", secret: "dup", purpose: "x", issuedAt: "2026-05-01" }),
        blankItem({ id: "2", secret: "dup", purpose: "y", issuedAt: "2026-05-01", expiresAt: "2026-05-20" }),
        blankItem({ id: "3", secret: "z", purpose: "", issuedAt: "2025-01-01", expiresAt: "2026-06-05" }),
      ],
      now,
    );
    const kinds = issues.map((i) => `${i.itemId}:${i.kind}`).sort();
    expect(kinds).toEqual(["1:duplicate", "2:duplicate", "2:expired", "3:expiring", "3:no-purpose", "3:old"]);
  });

  it("scores passwords", () => {
    expect(passwordScore("short")).toBe(0);
    expect(passwordScore("aaaaaaaaaaaaaaaa")).toBe(1);
    expect(passwordScore("Tr0ub4dor&3-horse-staple")).toBe(4);
  });
});
