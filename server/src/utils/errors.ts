import type { Request, Response } from "express";

// Consistent error envelope: {error:{code,message,requestId}}
export function sendError(req: Request, res: Response, status: number, code: string, message: string): void {
  res.status(status).json({ error: { code, message, requestId: req.requestId } });
}
