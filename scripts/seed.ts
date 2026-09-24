/**
 * Seed stub — prepared in Phase 00, not wired for production use.
 * Real seed data (skills, course, test users) lands in Phase 01.
 *
 * Usage (Phase 01+): pnpm seed
 */
async function main() {
  console.log(
    "Seed mechanism prepared but not implemented yet (see phase-01-auth-database.md).",
  );
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
