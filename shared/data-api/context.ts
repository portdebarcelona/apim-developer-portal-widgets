import {askForSecrets, type Secrets} from '@azure/api-management-custom-widgets-tools';
import {DataApiError} from './client';
export function portalContextProvider(expectedOrigin: string) {
  let pending: Promise<Secrets> | undefined;
  return async () => {
    // Deduplicate outstanding SDK requests without retaining a resolved token.
    pending ??= askForSecrets('app').finally(()=>{pending=undefined;});
    const context=await pending;
    if(context.parentLocation?.origin!==expectedOrigin)throw new DataApiError('context');
    return context;
  };
}
