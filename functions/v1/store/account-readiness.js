import {handleAccountGateway} from '../../../shared/store-account-gateway.mjs'
export const onRequest=context=>handleAccountGateway(context.request,context.env)
