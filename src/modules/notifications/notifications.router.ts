import { Router } from "express";
import { authenticate } from "../../middlewares/authenticate.js";
import { asyncHandler } from "../../middlewares/async-handler.js";
import {
  listNotificationsController,
  markAllNotificationsReadController,
  markNotificationReadController,
} from "./notifications.controller.js";
import { requirePermission } from "../../middlewares/authorize.js";
import { validateParams } from "../../middlewares/validate-params.js";
import { IdParamDto } from "../../common/dtos/id-param.dto.js";

const router = Router();
router.use(authenticate);

router.get(
  "/",
  // requirePermission('notifications:read'),
  asyncHandler(listNotificationsController),
);

router.patch(
  "/read-all",
  // requirePermission('notifications:update'),
  asyncHandler(markAllNotificationsReadController),
);
router.patch(
  "/:id/read",
  // requirePermission('notifications:update'),
  validateParams(IdParamDto),
  asyncHandler(markNotificationReadController),
);

export default router;
