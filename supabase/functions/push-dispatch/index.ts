import { createPushDispatchHandler } from '../_shared/dispatchHandler.ts';

Deno.serve(createPushDispatchHandler(key => Deno.env.get(key)));
