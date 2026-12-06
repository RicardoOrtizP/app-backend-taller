import type { Request, Response } from "express";
import type { ListOrdersQueryDto } from "../dtos/list-order-query.dto.js";
import {
  confirmOrderGone,
  createOrder,
  getItemsRanking,
  getOrderById,
  getOrderReceipt,
  listKanban,
  listOrderHistory,
  listOrders,
  quoteOrder,
  updateOrder,
  updateOrderStatus,
} from "../services/order.service.js";
import type { OrderHistoryQueryDto } from "../dtos/order-history-query.dto.js";
import type { RankingQueryDto } from "../dtos/ranking-query.dto.js";
import type { IdParamDto } from "../../../common/dtos/id-param.dto.js";
import type { CreateOrderDto } from "../dtos/create-order.dto.js";
import { getAuthUser } from "../../../middlewares/authenticate.js";
import type { QuoteOrderDto } from "../dtos/quote-order.dto.js";
import type { UpdateOrderStatusDto } from "../dtos/update-order-status.dto.js";
import type { UpdateOrderDto } from "../dtos/update-order.dto.js";

/**
 * Payload directo, como en auth, users y todos
 * con cliente e items anidados
 */
export const listOrdersController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const query = req.query as unknown as ListOrdersQueryDto;
  res.json(await listOrders(query));
};

export const listKanbanController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  res.json(await listKanban());
};

export const listOrderHistoryController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const query = req.query as unknown as OrderHistoryQueryDto;
  res.json(await listOrderHistory(query));
};

export const getItemsRankingController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const query = req.query as unknown as RankingQueryDto;
  res.json(await getItemsRanking(query));
};

export const getOrderReceiptController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const params = req.params as unknown as IdParamDto;
  res.json(await getOrderReceipt(String(params.id)));
};

export const getOrderByIdController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const params = req.params as unknown as IdParamDto;
  res.json(await getOrderById(params.id));
};

export const createOrderController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  res
    .status(201)
    .json(await createOrder(req.body as CreateOrderDto, getAuthUser(res).id));
};

export const quoteOrderController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const params = req.params as unknown as IdParamDto;
  res.json(await quoteOrder(params.id, req.body as QuoteOrderDto));
};

export const confirmOrderController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  confirmOrderGone();
};

export const updateOrderStatusController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const params = req.params as unknown as IdParamDto;
  const dto = req.body as UpdateOrderStatusDto;
  res.json(
    await updateOrderStatus(params.id, dto.status, getAuthUser(res).id, {
      collectBalance: dto.collectBalance ?? false,
    }),
  );
};

export const updateOrderController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const params = req.params as unknown as IdParamDto;
  const dto = req.body as UpdateOrderDto;
  res.json(await updateOrder(params.id, dto, getAuthUser(res).id));
};
