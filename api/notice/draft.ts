import type { Request, Response } from 'express';
import { executeDraftNotice, mapGeminiError } from '../../server/handlers.ts';

export default async function handler(req: Request, res: Response) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  try {
    const result = await executeDraftNotice(req.body);
    res.status(result.statusCode).json(result.payload);
  } catch (error) {
    const mapped = mapGeminiError(error);
    res.status(mapped.statusCode).json({ error: mapped.message });
  }
}
