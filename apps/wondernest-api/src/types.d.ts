import type { AuthPrincipal } from '@wonder/domain-identity';
import type { WonderRequestContext } from '@wonder/identity-context';

declare global {
  namespace Express {
    interface Request {
      wonderContext?: WonderRequestContext;
      authPrincipal?: AuthPrincipal;
      rawAccessToken?: string;
    }
  }
}
export {};
