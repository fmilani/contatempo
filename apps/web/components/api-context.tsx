"use client"

import { createContext, use, type ReactNode } from "react"
import type { Api } from "@/lib/api"

const ApiContext = createContext<Api | null>(null)
// False once records moved into the account after the server read the page: its copy is then
// out of date, so the page reads for itself instead.
const ServerDataContext = createContext(true)

function ApiProvider({
  api,
  serverData,
  children,
}: {
  api: Api
  serverData?: boolean
  children: ReactNode
}) {
  return (
    <ApiContext value={api}>
      <ServerDataContext value={serverData ?? true}>{children}</ServerDataContext>
    </ApiContext>
  )
}

function useServerData() {
  return use(ServerDataContext)
}

function useApi() {
  const api = use(ApiContext)
  if (!api) throw new Error("useApi must be used inside an ApiProvider")
  return api
}

export { ApiProvider, useApi, useServerData }
