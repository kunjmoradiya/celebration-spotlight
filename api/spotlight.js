import {handle} from '../lib/handler.mjs'

export default {
  async fetch(request) { return handle(request) }
}
