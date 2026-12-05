import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({root:import.meta.dirname,plugins:[react()],server:{port:3006,proxy:{'/api':process.env.KANBAN_API_ORIGIN||'http://127.0.0.1:3336'}},build:{outDir:'../../dist/apps/web-kanban',emptyOutDir:true}})
