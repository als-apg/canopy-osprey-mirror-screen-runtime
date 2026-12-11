// The module worker that holds the library's channel indexes (channelIndexWorker.ts).
import { serveChannelIndex, type ChannelIndexPort } from './channelIndexWorker.js';

serveChannelIndex(self as unknown as ChannelIndexPort);
