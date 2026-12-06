import type { EntityManager } from "typeorm";
import { pageSkip, toPage, type Page } from "../../../common/pagination.js";
import { escapeLike } from "../../../common/utils/escape.js";
import { AppDataSource } from "../../../config/data-source.js";
import { ConflictError, NotFoundError } from "../../../errors/http-errors.js";
import type { ListCustomersQueryDto } from "../dtos/list-customer-query.dto.js";
import type { RegisterCustomerDto } from "../dtos/register-customer.dto.js";
import { CustomerEntity } from "../entities/customer.entity.js";
import type { PublicCustomer } from "../types/customers.types.js";
import { normalizePhone } from "../../orders/types/order.types.js";
import { OrderEntity } from "../../orders/entities/order.entity.js";

function customers() {
  return AppDataSource.getRepository(CustomerEntity);
}

export interface CustomerInput {
  customerId?: string | null;
  name: string;
  phone: string;
  // email: string;
  // address: string;
}

export function toPublicCustomer(customer: CustomerEntity): PublicCustomer {
  return {
    id: customer.id,
    name: customer.name,
    phone: customer.phone,
    createdAt: customer.createdAt,
  };
}

export async function findCustomerByPhone(
  phone: string,
): Promise<PublicCustomer> {
  const customer = await customers().findOneBy({ phone });
  if (!customer) throw new NotFoundError("Cliente no encontrado.");
  return toPublicCustomer(customer);
}

export async function registerCustomer(
  dto: RegisterCustomerDto,
): Promise<PublicCustomer> {
  const customerExisting = await customers().findOneBy({ phone: dto.phone });
  if (customerExisting) {
    throw new ConflictError(
      "Ya existe un cliente registrado con este número de teléfono.",
    );
  }
  const customer = await customers().save(
    customers().create({
      name: dto.name,
      phone: dto.phone,
    }),
  );
  return toPublicCustomer(customer);
}

export async function findCustomerById(id: string): Promise<PublicCustomer> {
  const customer = await customers().findOneBy({ id });
  if (!customer) {
    throw new NotFoundError("Cliente no encontrado.");
  }
  return toPublicCustomer(customer);
}

export async function listCustomers(
  query: ListCustomersQueryDto,
): Promise<Page<PublicCustomer>> {
  const { page, limit, search, sortBy, sortOrder } = query;

  const qb = customers().createQueryBuilder("customer");

  if (search) {
    const term = `%${escapeLike(search.trim())}%`;
    qb.andWhere(`(customer.name ILIKE :term OR customer.phone ILIKE :term)`, {
      term,
    });
  }
  qb.orderBy(`customer.${sortBy}`, sortOrder).addOrderBy("customer.id", "ASC");

  const [all, total] = await qb
    .skip(pageSkip(page, limit))
    .take(limit)
    .getManyAndCount();
  return toPage(all.map(toPublicCustomer), total, page, limit);
}

export async function findOrCreate(
  values: CustomerInput,
): Promise<CustomerEntity> {
  if (values.customerId) {
    const customer = await customers().findOneBy({ id: values.customerId });
    if (!customer || customer.phone !== values.phone) {
      throw new ConflictError(
        "El cliente seleccionado no coincide con el teléfono.",
      );
    }
    return customer;
  }
  // Unico por telefono, en conflicto no se hace nada
  await customers()
    .createQueryBuilder()
    .insert()
    .into(CustomerEntity)
    .values({ name: values.name.trim(), phone: values.phone })
    .orIgnore()
    .execute();
  const customer = await customers().findOneBy({ phone: values.phone });
  if (!customer) throw new NotFoundError("No fue posible obtener el cliente.");
  return customer;
}

export async function resolveOrCreateCustomer(
  manager: EntityManager,
  dto: RegisterCustomerDto,
  customerId?: string,
): Promise<CustomerEntity> {
  const repo = manager.getRepository(CustomerEntity);

  if (customerId) {
    const byId = await repo.findOneBy({ id: customerId });
    if (!byId) throw new NotFoundError("Cliente no encontrado.");
    return byId;
  }
  const phoneNormalized = normalizePhone(dto.phone);
  if (phoneNormalized) {
    const byPhone = await repo.findOneBy({ phone: phoneNormalized });
    if (byPhone) {
      // El telefono manda: si el nombre viene distrito y no vacío
      if (
        dto.name &&
        dto.name.trim() !== "" &&
        byPhone.name !== dto.name.trim()
      ) {
        byPhone.name = dto.name.trim();
        await repo.save(byPhone);
      }
      return byPhone;
    }
  }
  return repo.save(
    repo.create({
      name: dto.name,
      phone: dto.phone,
    }),
  );
}

export async function getCustomerById(id: string): Promise<PublicCustomer> {
  const customer = await customers().findOneBy({ id });
  if (!customer) throw new NotFoundError("Cliente no encontrado.");
  const result = toPublicCustomer(customer);
  await enrichCustomersWithStats([result]);
  return result;
}

// enrichCustomersWithStats = enriquecer clientes: a cada uno le pone su
// cantidad de pedidos (ordersCount) y su último pedido (lastOrder).
async function enrichCustomersWithStats(
  items: PublicCustomer[],
): Promise<void> {
  if (items.length === 0) return;
  const ids = items.map((c) => c.id);
  const orders = AppDataSource.getRepository(OrderEntity);

  const counts = await orders
    .createQueryBuilder("order")
    .select("order.customerId", "customerId")
    .addSelect("COUNT(*)", "count")
    .where("order.customerId IN (:...ids)", { ids })
    .groupBy("order.customerId")
    .getRawMany<{ customerId: string; count: string }>();

  const countByCustomer = new Map(
    counts.map((row) => [row.customerId, Number(row.count)]),
  );

  const latest = await orders
    .createQueryBuilder("order")
    .where("order.customerId IN (:...ids)", { ids })
    .orderBy("order.createdAt", "DESC")
    .addOrderBy("order.id", "ASC")
    .getMany();
  const lastByCustomer = new Map<string, OrderEntity>();
  for (const order of latest) {
    if (!lastByCustomer.has(order.customerId))
      lastByCustomer.set(order.customerId, order);
  }

  for (const customer of items) {
    customer.ordersCount = countByCustomer.get(customer.id) ?? 0;
    const last = lastByCustomer.get(customer.id);
    customer.lastOrder = last
      ? {
          folio: last.folio,
          totalCents: last.totalCents,
          status: last.status,
          createdAt: last.createdAt.toISOString(),
        }
      : null;
  }
}
