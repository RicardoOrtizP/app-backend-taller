import { Router } from "express";
import { authenticate } from "../../../middlewares/authenticate.js";
import { validateQuery } from "../../../middlewares/validate-query.js";
import { ListOrdersQueryDto } from "../dtos/list-order-query.dto.js";
import { asyncHandler } from "../../../middlewares/async-handler.js";
import {
  cancelOrderController,
  confirmOrderController,
  createOrderController,
  getItemsRankingController,
  getOrderByIdController,
  getOrderReceiptController,
  listKanbanController,
  listOrderHistoryController,
  listOrderPaymentsController,
  listOrdersController,
  quoteOrderController,
  registerOrderPaymentController,
  updateOrderController,
  updateOrderStatusController,
} from "../controllers/order.controller.js";
import { OrderHistoryQueryDto } from "../dtos/order-history-query.dto.js";
import { requirePermission } from "../../../middlewares/authorize.js";
import { RankingQueryDto } from "../dtos/ranking-query.dto.js";
import { validateParams } from "../../../middlewares/validate-params.js";
import { IdParamDto } from "../../../common/dtos/id-param.dto.js";
import { CreateOrderDto } from "../dtos/create-order.dto.js";
import { validateDto } from "../../../middlewares/validate-dto.js";
import { QuoteOrderDto } from "../dtos/quote-order.dto.js";
import { UpdateOrderStatusDto } from "../dtos/update-order-status.dto.js";
import { UpdateOrderDto } from "../dtos/update-order.dto.js";
import { CreateOrderPaymentDto } from "../dtos/create-order-payment.dto.js";
import { CancelOrderDto } from "../dtos/cancel-order.dto.js";

const router = Router();
router.use(authenticate);

router.get(
  "/",
  /* requirePermission('orders:read') */ validateQuery(ListOrdersQueryDto),
  asyncHandler(listOrdersController),
);
router.get(
  "/kanban",
  /**requirePermission('orders:read') */ asyncHandler(listKanbanController),
);

router.get(
  "/history",
  /*requirePermission('orders:read'),*/
  validateQuery(OrderHistoryQueryDto),
  asyncHandler(listOrderHistoryController),
);
router.get(
  "/ranking/items",
  /*requirePermission('orders:read'),*/
  validateQuery(RankingQueryDto),
  asyncHandler(getItemsRankingController),
);
router.get(
  "/:id/receipt",
  //   requirePermission('orders:read'),
  validateParams(IdParamDto),
  asyncHandler(getOrderReceiptController),
);
router.get(
  "/:id",
  //   requirePermission('orders:read'),
  validateParams(IdParamDto),
  asyncHandler(getOrderByIdController),
);
router.post(
  "/",
  //   requirePermission('orders:create'),
  validateDto(CreateOrderDto),
  asyncHandler(createOrderController),
);

router.patch(
  "/:id",
  // requirePermission('orders:update'),
  validateParams(IdParamDto),
  validateDto(UpdateOrderDto),
  asyncHandler(updateOrderController),
);

router.patch(
  "/:id/quote",
  //   requirePermission('orders:quote'),
  validateParams(IdParamDto),
  validateDto(QuoteOrderDto),
  asyncHandler(quoteOrderController),
);
router.post(
  "/:id/confirm",
  //   requirePermission('orders:confirm'),
  validateParams(IdParamDto),
  asyncHandler(confirmOrderController),
);
router.patch(
  "/:id/status",
  //   requirePermission("orders:update"),
  validateParams(IdParamDto),
  validateDto(UpdateOrderStatusDto),
  asyncHandler(updateOrderStatusController),
);

router.post(
  "/:id/payments",
  validateParams(IdParamDto),
  validateDto(CreateOrderPaymentDto),
  asyncHandler(registerOrderPaymentController),
);

router.get(
  "/:id/payments",
  // requirePermission('orders:read'),
  validateParams(IdParamDto),
  asyncHandler(listOrderPaymentsController),
);
router.post(
  "/:id/cancel",
  // requirePermission('orders:update'),
  validateParams(IdParamDto),
  validateDto(CancelOrderDto),
  asyncHandler(cancelOrderController),
);

export default router;
