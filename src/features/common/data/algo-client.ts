import { AlgorandClient, Config } from '@algorandfoundation/algokit-utils'
import { networkConfigAtom } from '@/features/network/data'
import { settingsStore } from '@/features/settings/data'
import algosdk from 'algosdk'
import { WalletId } from '@txnlab/use-wallet-react'
import { localnetId, NetworkConfig, NetworkConfigWithId } from '@/features/network/data/types'
import { ClientManager } from '@algorandfoundation/algokit-utils/types/client-manager'
import { AlgoClientConfig } from '@algorandfoundation/algokit-utils/types/network-client'
import {
  getNodelyTurnstileToken,
  isNodelyTurnstileHost,
  nodelyTurnstileHeader,
  onNodelyTurnstileTokenChange,
} from '@/features/nodely-turnstile'

Config.configure({
  logger: Config.getLogger(true),
})

const shouldCreateKmdClient = (config: NetworkConfig) => {
  return config.kmd && config.kmd.token && config.walletIds.includes(WalletId.KMD)
}

const hasApiToken = (token: AlgoClientConfig['token']) =>
  typeof token === 'string' ? token.length > 0 : !!token && Object.keys(token).length > 0

// Nodely edges: send the Turnstile JWT instead of an (empty) API token header.
// A real API token wins, since token traffic skips the Turnstile path.
const withNodelyTurnstile = (config: AlgoClientConfig): AlgoClientConfig => {
  const jwt = getNodelyTurnstileToken()
  if (!jwt || hasApiToken(config.token) || !isNodelyTurnstileHost(config.server)) return config
  return { ...config, token: { [nodelyTurnstileHeader]: jwt } }
}

// Init the network config from local storage
const networkConfig = settingsStore.get(networkConfigAtom)
let currentNetworkConfig: NetworkConfigWithId | undefined

export let indexer = ClientManager.getIndexerClient(withNodelyTurnstile(networkConfig.indexer))
export let algod = ClientManager.getAlgodClient(withNodelyTurnstile(networkConfig.algod))
export let kmd: algosdk.Kmd | undefined = shouldCreateKmdClient(networkConfig) ? ClientManager.getKmdClient(networkConfig.kmd!) : undefined

export let algorandClient = AlgorandClient.fromClients({ algod, indexer, kmd })

export const updateClientConfig = (networkConfig: NetworkConfigWithId) => {
  currentNetworkConfig = networkConfig
  indexer = ClientManager.getIndexerClient(withNodelyTurnstile(networkConfig.indexer))
  algod = ClientManager.getAlgodClient(withNodelyTurnstile(networkConfig.algod))
  kmd = shouldCreateKmdClient(networkConfig) ? ClientManager.getKmdClient(networkConfig.kmd!) : undefined

  algorandClient = AlgorandClient.fromClients({ algod, indexer, kmd })
  if (networkConfig.id !== localnetId) {
    algorandClient.setDefaultValidityWindow(200)
  }
}

// Rebuild the clients whenever the Turnstile token is issued or renewed
onNodelyTurnstileTokenChange(() => {
  if (currentNetworkConfig) updateClientConfig(currentNetworkConfig)
})
