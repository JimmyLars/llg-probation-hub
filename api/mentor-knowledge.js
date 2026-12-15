// TEMPORARY one-time loader for the AI Mentor knowledge base (removed right after loading).
import { createRequire } from 'module'
const require = createRequire(import.meta.url)
const knowledge = require('./_mentor-knowledge.json')
export default function handler(req, res) {
  if (req.headers['x-load-token'] !== '6KZPvhVsGAkZ7q8FmsFsFp9XUyZ9pZqq') return res.status(404).end()
  res.setHeader('Cache-Control', 'no-store')
  res.status(200).json(knowledge)
}
