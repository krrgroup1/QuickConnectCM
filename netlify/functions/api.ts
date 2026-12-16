import serverless from 'serverless-http';
import { createApiApp } from '../../backend/src/app.js';

const app = createApiApp();

export const handler = serverless(app);
