import { AlgorandClient, Config } from '@algorandfoundation/algokit-utils'
import { networkConfigAtom } from '@/features/network/data'
import { settingsStore } from '@/features/settings/data'
import algosdk from 'algosdk'
import { WalletId } from '@txnlab/use-wallet-react'
import { localnetId, NetworkConfig, NetworkConfigWithId } from '@/features/network/data/types'
import { ClientManager } from '@algorandfoundation/algokit-utils/types/client-manager'
import { AlgoClientConfig } from '@algorandfoundation/algokit-utils/types/network-client'
import { isNodelyAuthEnabled, isNodelyAuthHost } from '@/features/nodely-auth'
import { algodTokenHeader, indexerTokenHeader, NodelyAuthHttpClient } from '@/features/nodely-auth/http-client'

Config.configure({
  logger: Config.getLogger(true),
})

const shouldCreateKmdClient = (config: NetworkConfig) => {
  return config.kmd && config.kmd.token && config.walletIds.includes(WalletId.KMD)
}

const hasApiToken = (token: AlgoClientConfig['token']) =>
  typeof token === 'string' ? token.length > 0 : !!token && Object.keys(token).length > 0

// On Nodely edges the API JWT takes the place of an unset SDK token. A real API token wins, unchanged.
export const usesNodelyAuth = (config: AlgoClientConfig) =>
  isNodelyAuthEnabled() && !hasApiToken(config.token) && isNodelyAuthHost(config.server)

const getIndexerClient = (config: AlgoClientConfig) =>
  usesNodelyAuth(config)
    ? new algosdk.Indexer(new NodelyAuthHttpClient(indexerTokenHeader, config.server, config.port))
    : ClientManager.getIndexerClient(config)

const getAlgodClient = (config: AlgoClientConfig) =>
  usesNodelyAuth(config)
    ? new algosdk.Algodv2(new NodelyAuthHttpClient(algodTokenHeader, config.server, config.port), config.server)
    : ClientManager.getAlgodClient(config)

// Init the network config from local storage
const networkConfig = settingsStore.get(networkConfigAtom)

export let indexer = getIndexerClient(networkConfig.indexer)
export let algod = getAlgodClient(networkConfig.algod)
export let kmd: algosdk.Kmd | undefined = shouldCreateKmdClient(networkConfig) ? ClientManager.getKmdClient(networkConfig.kmd!) : undefined

export let algorandClient = AlgorandClient.fromClients({ algod, indexer, kmd })

export const updateClientConfig = (networkConfig: NetworkConfigWithId) => {
  indexer = getIndexerClient(networkConfig.indexer)
  algod = getAlgodClient(networkConfig.algod)
  kmd = shouldCreateKmdClient(networkConfig) ? ClientManager.getKmdClient(networkConfig.kmd!) : undefined

  algorandClient = AlgorandClient.fromClients({ algod, indexer, kmd })
  if (networkConfig.id !== localnetId) {
    algorandClient.setDefaultValidityWindow(200)
  }
}
