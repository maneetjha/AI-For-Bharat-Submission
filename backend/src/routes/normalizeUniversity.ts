/**
 * Backend API route for university normalization (local data/universities.json + Fuse.js).
 * GET /api/normalize-university?name=MIT&country=United%20States
 */
import express from 'express';
import { getCanonicalUniversityName } from '../utils/universityNormalizer.js';

const router = express.Router();

router.get('/', async (req, res) => {
  try {
    const name = typeof req.query.name === 'string' ? req.query.name.trim() : '';
    const country = typeof req.query.country === 'string' ? req.query.country.trim() : undefined;

    if (!name) {
      return res.status(400).json({ message: 'Query parameter "name" is required' });
    }

    const result = await getCanonicalUniversityName(name, country || undefined);
    res.json(result);
  } catch (err: any) {
    console.warn('[normalize-university] Error:', err?.message || err);
    const fallbackName = typeof req.query.name === 'string' ? req.query.name.trim() : '';
    res.json({ canonicalName: fallbackName, changed: false });
  }
});

export default router;
