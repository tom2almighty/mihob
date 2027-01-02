import { useQuery, useQueryClient } from "@tanstack/react-query"
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { toast } from "sonner"
import { api, getStoredToken, queryKeys, setStoredToken, TOKEN_KEY } from "./api"
import i18n from "./i18n"
import type { Admin } from "./types"

interface AuthContextValue {
  token: string | null
  admin: Admin | null
  isLoading: boolean
  loginSuccess: (token: string, admin: Admin) => void
  updateToken: (token: string) => void
  logout: () => void
}

const AuthContext = createContext<AuthContextValue>({
  token: null,
  admin: null,
  isLoading: true,
  loginSuccess: () => {},
  updateToken: () => {},
  logout: () => {},
})

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(() => getStoredToken())
  const qc = useQueryClient()
  const lastExpiredToastRef = useRef(0)

  useEffect(() => {
    const onUnauth = () => {
      setToken(null)
      qc.clear()
      const now = Date.now()
      if (now - lastExpiredToastRef.current > 3000) {
        lastExpiredToastRef.current = now
        toast.error(i18n.t("auth.sessionExpired"))
      }
    }
    const onStorage = (e: StorageEvent) => {
      if (e.key !== TOKEN_KEY && e.key !== null) return
      const next = getStoredToken()
      setToken(next)
      if (!next) {
        qc.clear()
      }
    }
    window.addEventListener("mihob:unauthorized", onUnauth)
    window.addEventListener("storage", onStorage)
    return () => {
      window.removeEventListener("mihob:unauthorized", onUnauth)
      window.removeEventListener("storage", onStorage)
    }
  }, [qc])

  const meQuery = useQuery({
    queryKey: queryKeys.me,
    queryFn: api.me,
    enabled: Boolean(token),
    retry: false,
  })

  const loginSuccess = useCallback(
    (nextToken: string, admin: Admin) => {
      setStoredToken(nextToken)
      setToken(nextToken)
      qc.setQueryData(queryKeys.me, admin)
    },
    [qc]
  )

  const updateToken = useCallback((nextToken: string) => {
    setStoredToken(nextToken)
    setToken(nextToken)
  }, [])

  const logout = useCallback(() => {
    setStoredToken(null)
    setToken(null)
    qc.clear()
  }, [qc])

  const isLoading = Boolean(token) && meQuery.isLoading
  const admin = meQuery.data ?? null
  const value = useMemo<AuthContextValue>(
    () => ({ token, admin, isLoading, loginSuccess, updateToken, logout }),
    [token, admin, isLoading, loginSuccess, updateToken, logout]
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  return useContext(AuthContext)
}
