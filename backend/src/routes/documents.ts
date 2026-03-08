import express from 'express';
import multer from 'multer';
import { authenticateToken, AuthRequest } from '../middleware/auth.js';
import {
  deleteApplicationDocument,
  downloadApplicationDocument,
  listApplicationDocuments,
  updateApplicationDocument,
  uploadApplicationDocument,
} from '../controllers/applicationHubController.js';

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: Number(process.env.DOCUMENT_UPLOAD_MAX_BYTES || 8 * 1024 * 1024),
  },
  fileFilter: (_req, file, cb) => {
    const allowed = new Set([
      'application/pdf',
      'image/png',
      'image/jpeg',
      'image/webp',
      'text/plain',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ]);
    if (!allowed.has(file.mimetype)) {
      cb(new Error('Unsupported file type. Please upload PDF, DOC/DOCX, PNG, JPG, WEBP, or TXT.'));
      return;
    }
    cb(null, true);
  },
});

router.get('/', authenticateToken, async (req: AuthRequest, res) => listApplicationDocuments(req, res));
router.post('/upload', authenticateToken, upload.single('file'), async (req: AuthRequest, res) => uploadApplicationDocument(req, res));
router.get('/:documentId/download', authenticateToken, async (req: AuthRequest, res) => downloadApplicationDocument(req, res));
router.patch('/:documentId', authenticateToken, async (req: AuthRequest, res) => updateApplicationDocument(req, res));
router.delete('/:documentId', authenticateToken, async (req: AuthRequest, res) => deleteApplicationDocument(req, res));

export default router;
