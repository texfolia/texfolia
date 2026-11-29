import * as v from "valibot";

export const listNotificationsSchema = v.optional(
  v.object({
    limit: v.optional(
      v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(100)),
    ),
  }),
);

export const markNotificationReadSchema = v.object({
  notificationId: v.pipe(v.string(), v.uuid()),
});
