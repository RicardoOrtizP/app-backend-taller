import type { Request, Response } from "express";
import { getAuthUser } from "../../middlewares/authenticate.js";
import {
  listUnreadNotifications,
  markAllNotificationsAsRead,
  markNotificationAsRead,
} from "./notifications.service.js";

export const listNotificationsController = async (
  _req: Request,
  res: Response,
): Promise<void> => {
  res.json(await listUnreadNotifications());
};

export const markNotificationReadController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  res.json(
    await markNotificationAsRead(String(req.params.id), getAuthUser(res).id),
  );
};

export const markAllNotificationsReadController = async (
  _req: Request,
  res: Response,
): Promise<void> => {
  const updatedCount = await markAllNotificationsAsRead(getAuthUser(res).id);
  res.json({ updatedCount });
};
