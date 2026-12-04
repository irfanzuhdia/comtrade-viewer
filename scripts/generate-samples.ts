/// <reference types="bun-types" />
/**
 * Tulis berkas COMTRADE SINTETIS ke public/samples.
 * Jalankan: bun run samples
 *
 * Deterministik (PRNG ber-seed): menjalankan ulang menghasilkan byte yang sama.
 */
import { mkdirSync, writeFileSync } from "fs";
import { join } from "path";
import { generateSyntheticComtrade, SyntheticFault } from "../lib/comtrade/samples";

const OUT = join(import.meta.dir, "..", "public", "samples");
mkdirSync(OUT, { recursive: true });

const plan: [SyntheticFault, "ASCII" | "BINARY"][] = [
  ["AG", "ASCII"],
  ["BC", "BINARY"],
  ["ABC", "ASCII"],
  ["Normal", "ASCII"],
];

for (const [fault, format] of plan) {
  const base = `synthetic-${fault.toLowerCase()}-${format.toLowerCase()}`;
  const { cfg, dat } = generateSyntheticComtrade(fault, format);
  writeFileSync(join(OUT, `${base}.cfg`), cfg);
  writeFileSync(join(OUT, `${base}.dat`), typeof dat === "string" ? dat : new Uint8Array(dat));
  console.log(`  ${base}.cfg / .dat`);
}
