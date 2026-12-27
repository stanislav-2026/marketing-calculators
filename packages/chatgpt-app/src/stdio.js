#!/usr/bin/env node
// Local stdio entry point, for MCP Inspector and other local clients.
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createAppServer } from './app.js';

await createAppServer().connect(new StdioServerTransport());
