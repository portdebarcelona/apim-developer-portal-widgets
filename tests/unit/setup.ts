import {vi} from 'vitest';
// Independent trusted iframe origin for unit tests; never derive trust from a context URL.
vi.stubGlobal('location',{origin:'https://portal.example'});
