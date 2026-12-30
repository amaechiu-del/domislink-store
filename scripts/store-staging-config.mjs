import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const identifier = (value) => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value)

function stagingName(value) {
  return typeof value === 'string' && /^[a-z0-9][a-z0-9-]{0,53}-staging$/.test(value)
}

export function createStagingConfig(input, apiDir) {
  const { accountId, workerName, databaseName, databaseId, bucketName, payService,
    tenantId, oidcClientId, payClientId } = input ?? {}
  const sandboxCheckout = input?.enableSandboxCheckout === true
  const pilotFinance=input?.enableResellerFinance===true
  if(pilotFinance&&(!sandboxCheckout||input?.enableResellers!==true||!identifier(input.resellerPolicyOwnerSubject)))throw new Error('Pilot finance requires sandbox, reseller enablement and an explicitly configured owner subject')
  const pilotReady=input?.enablePilotReadiness===true
  if(pilotReady&&(!pilotFinance||input?.enableMerchantAssets!==true))throw new Error('Pilot readiness requires all isolated pilot flags')
  const registryEnabled=input?.enableRegistry===true
  const communicationsEnabled=input?.enableCommunications===true
  if(communicationsEnabled && (!stagingName(input.communicationsService)||
    [workerName,payService,input.registryService].includes(input.communicationsService)||
    !identifier(input.communicationsAudience)))throw new Error('Supply existing isolated Communications binding and audience')
  if(input?.enableMerchantAssets===true&&!sandboxCheckout) throw new Error('Merchant asset upload requires isolated sandbox checkout')
  if(registryEnabled && (!stagingName(input.registryService) || input.registryService===workerName || (sandboxCheckout && input.registryService===payService) ||
    !identifier(input.registryClientId) || !/^[a-z][a-z0-9-]{1,63}$/.test(input.registryServiceId??'')))
    throw new Error('Supply existing isolated Registry binding and scoped client configuration')
  if (!/^[a-f0-9]{32}$/.test(accountId ?? '') ||
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(databaseId ?? '') ||
      ![workerName, databaseName, bucketName].every(stagingName) ||
      ![tenantId, oidcClientId].every(identifier) ||
      (sandboxCheckout && (!stagingName(payService) || !identifier(payClientId)))) {
    throw new Error('Supply the existing staging resource names, account and D1 IDs, and client configuration')
  }
  if (sandboxCheckout && workerName === payService) throw new Error('Store and Pay must use distinct staging Workers')

  return {
    name: workerName,
    account_id: accountId,
    main: resolve(apiDir, 'worker.mjs'),
    compatibility_date: '2026-07-30',
    workers_dev: false,
    preview_urls: false,
    ...(input.includeBuyerAssets === true ? {
      assets: {
        directory: resolve(apiDir, '../web/dist'),
        not_found_handling: 'single-page-application',
        run_worker_first: ['/v1/store/*', '/health', '/ready', '/ready/account', '/ready/pilot'],
      },
    } : {}),
    vars: {
      STORE_TENANT_ID: tenantId,
      STORE_OIDC_CLIENT_ID: oidcClientId,
      ...(sandboxCheckout ? { PAY_CLIENT_ID: payClientId } : {}),
      STORE_CHECKOUT_MODE: sandboxCheckout ? 'sandbox' : 'disabled',
      STORE_REFUND_SWEEP_ENABLED: 'false',
      STORE_PILOT_READINESS_ENABLED: pilotReady?'true':'false',
      STORE_RESELLERS_ENABLED: input?.enableResellers===true?'true':'false',
      STORE_RESELLER_FINANCE_ENABLED: pilotFinance?'true':'false',
      ...(pilotFinance?{STORE_RESELLER_POLICY_OWNER_SUBJECT:input.resellerPolicyOwnerSubject}:{}),
      STORE_PUBLIC_CATALOG_ENABLED: input.enablePublicCatalog===true?'true':'false',
      STORE_BUYER_ENROLLMENT_ENABLED: input.enableBuyerEnrollment === true ? 'true' : 'false',
      ...(communicationsEnabled?{STORE_COMMUNICATIONS_ENABLED:'true',STORE_COMMUNICATIONS_AUDIENCE:input.communicationsAudience}:{}),
      ...(registryEnabled?{STORE_REGISTRY_ENABLED:'true',REGISTRY_CLIENT_ID:input.registryClientId,REGISTRY_SERVICE_ID:input.registryServiceId}:{}),
      ...(sandboxCheckout && input.enableMerchantAssets===true?{STORE_MERCHANT_ASSETS_ENABLED:'true'}:{}),
    },
    d1_databases: [{
      binding: 'STORE_DB',
      database_name: databaseName,
      database_id: databaseId,
      migrations_dir: resolve(apiDir, 'migrations'),
    }],
    r2_buckets: [{ binding: 'STORE_DOWNLOADS', bucket_name: bucketName }],
    services: [...(sandboxCheckout ? [{ binding: 'PAY_SANDBOX', service: payService }] : []),
      ...(registryEnabled?[{binding:'REGISTRY',service:input.registryService}]:[]),
      ...(communicationsEnabled?[{binding:'COMMUNICATIONS',service:input.communicationsService}]:[])],
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const [inputPath, outputPath] = process.argv.slice(2)
    if (!inputPath || !outputPath) throw new Error('Usage: node scripts/store-staging-config.mjs input.json output.json')
    const input = JSON.parse(await readFile(inputPath, 'utf8'))
    const config = createStagingConfig(input, fileURLToPath(new URL('../apps/api/', import.meta.url)))
    await writeFile(outputPath, JSON.stringify(config, null, 2) + '\n', { flag: 'wx' })
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
