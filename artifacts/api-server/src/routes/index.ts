import { Router, type IRouter } from "express";
import healthRouter from "./health";
import authRouter from "./auth";
import profileRouter from "./profile";
import invoicesRouter from "./invoices";
import dashboardRouter from "./dashboard";
import gstReportRouter from "./gst-report";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(profileRouter);
router.use(invoicesRouter);
router.use(dashboardRouter);
router.use(gstReportRouter);

export default router;
