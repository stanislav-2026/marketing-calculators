#!/usr/bin/env node
// Local stdio entry point: one client, one process, no network.
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createServer } from './server.js';

await createServer().connect(new StdioServerTransport());
