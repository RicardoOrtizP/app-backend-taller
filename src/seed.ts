import "reflect-metadata";
import "dotenv/config";
import { AppDataSource } from "./config/data-source.js";
import { UserEntity } from "./modules/users/entities/user.entity.js";
import { hashPassword } from "./modules/auth/services/password.service.js";
/**
 * Crea el primer ADMIN. El registro público siempre crea USER, así
 * que sin este seed no habría forma de tener un admin.
 *
 *   ADMIN_EMAIL=admin@tuapp.com ADMIN_PASSWORD=UnaClaveLarga123 npm run seed
 *
 * Si el correo ya existe, no hace nada.
 */
async function seed(): Promise<void> {
  if (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD) {
    throw new Error(
      "Define ADMIN_EMAIL y ADMIN_PASSWORD en .env para crear el admin.",
    );
  }
  await AppDataSource.initialize();
  const repo = AppDataSource.getRepository(UserEntity);
  const existing = await repo.findOneBy({ email: process.env.ADMIN_EMAIL });
  if (existing) {
    console.log(
      `Ya existe un usuario con ${process.env.ADMIN_EMAIL}, no se creó nada.`,
    );
    return;
  }
  await repo.save(
    repo.create({
      name: String(process.env.ADMIN_NAME),
      email: String(process.env.ADMIN_EMAIL),
      passwordHash: await hashPassword(process.env.ADMIN_PASSWORD),
      role: "ADMIN",
      emailVerifiedAt: new Date(),
    }),
  );
  console.log(`Admin creado: ${process.env.ADMIN_EMAIL}`);
}

seed()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => AppDataSource.destroy());
