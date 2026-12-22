import cron from "node-cron";
import { env } from "@/config/env";
import { logger } from "@/config/logger";
import { sendLowStockReport } from "@/services/lowStockReport.service";
import { autoCloseAllStores } from "@/services/eod.service";

let tasks: ReturnType<typeof cron.schedule>[] = [];

function isPrimaryInstance() {
  const instance = process.env.NODE_APP_INSTANCE;
  return !instance || instance === "0";
}

/** Starts the background jobs (end-of-day low stock email). Called once from index.ts. */
export function startScheduler() {
  if (!isPrimaryInstance()) {
    logger.info({ instance: process.env.NODE_APP_INSTANCE }, "scheduler skipped on non-primary PM2 instance");
    return;
  }
  if (!cron.validate(env.lowStockCron)) {
    logger.warn({ expression: env.lowStockCron }, "LOW_STOCK_CRON is not a valid cron expression - low stock email disabled");
  } else {
  tasks.push(cron.schedule(
    env.lowStockCron,
    async () => {
      try {
        const result = await sendLowStockReport();
        logger.info(
          {
            items: result.items,
            sent: result.sent,
            recipients: result.sent ? result.recipients.length : 0,
            skipped: result.skipped,
            reason: result.reason,
          },
          "low stock report"
        );
      } catch (err) {
        logger.error({ err }, "low stock report failed");
      }
    },
    { timezone: env.cronTimezone }
  ));
  logger.info({ expression: env.lowStockCron, timezone: env.cronTimezone }, "low stock email scheduled");
  }

  if (!cron.validate(env.eodCron)) {
    logger.warn({ expression: env.eodCron }, "EOD_CRON is not a valid cron expression - automatic end-of-day close disabled");
    return;
  }
  tasks.push(
    cron.schedule(
      env.eodCron,
      async () => {
        try {
          const results = await autoCloseAllStores();
          logger.info({ results }, "automatic end-of-day close");
        } catch (err) {
          logger.error({ err }, "automatic end-of-day close failed");
        }
      },
      { timezone: env.cronTimezone }
    )
  );
  logger.info({ expression: env.eodCron, timezone: env.cronTimezone }, "automatic end-of-day close scheduled");
}

export function stopScheduler() {
  tasks.forEach((t) => t.stop());
  tasks = [];
}
