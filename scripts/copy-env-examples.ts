// `bun dev` runs this so a fresh checkout starts with the local defaults.
// Existing .env files are never touched.
import { copyFile, constants } from "node:fs/promises";

for (const dir of ["apps/web", "packages/db"]) {
  try {
    await copyFile(
      `${dir}/.env.example`,
      `${dir}/.env`,
      constants.COPYFILE_EXCL,
    );
    console.log(`Created ${dir}/.env from ${dir}/.env.example.`);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
}
