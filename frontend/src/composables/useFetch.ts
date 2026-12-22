import { ref, unref, type Ref } from 'vue'
import axios, { type AxiosError } from 'axios'
import { backendUrl, frontendUrl } from '@/CoreConstants'
import { useEventBus } from '@vueuse/core'
import ForestClientUserSession from '@/helpers/ForestClientUserSession'
import type { ValidationMessageType } from '@/dto/CommonTypesDto'

const notificationBus = useEventBus<ValidationMessageType | undefined>('error-notification')

type FetchHandler = {
  response: Ref<any>
  error: Ref<AxiosError>
  data: Ref<any>
  loading: Ref<boolean>
  fetch: () => { asyncResponse: any; controller: AbortController }
  handleErrorDefault: () => void
}

type MethodHandler = {
  response: Ref<any>
  error: Ref<AxiosError>
  responseBody: any
  loading: Ref<boolean>
  fetch: () => Promise<void>
  handleErrorDefault: () => void
}

/**
 * Fetch data from external resource
 * @param url resource URI
 * @param config axios configuration
 * @returns the data fetched
 */
export const useFetch = (url: string | Ref, config: any = {}): FetchHandler => {
  const data = ref(config.initialData || {})
  const info = useFetchTo(url, data, config)

  return info
}

const handleErrorDefault = (error: any) => {
  if (error.code === 'ERR_BAD_RESPONSE' || error.code === 'ERR_NETWORK') {
    notificationBus.emit({
      fieldId: 'internal.server.error',
      errorMsg: '',
    })
  } else if (error.code === 'ERR_BAD_REQUEST') {
    notificationBus.emit({
      fieldId: 'bad.request.error',
      errorMsg: '',
    })
  }
}

/**
 * Fetch data from external resource and store it into the data parameter
 * @param url resource URI
 * @param data the store where to put the data
 * @param config axios configuration
 * @returns a series of parameters containing the data fetched, the response, the error and the loading status
 */
export const useFetchTo = (
  url: string | Ref<string>,
  data: Ref<any>,
  config: any | Ref<any> = {},
): FetchHandler => {
  const defaultResponse = {}
  const defaultError = {}

  const response = ref<any>(defaultResponse)
  const error = ref<AxiosError>(defaultError)
  const loading = ref<boolean>(false)

  let hasEverSucceeded = false

  const getActualConfig = () => unref(config)

  const fetch = () => {
    loading.value = true

    const actualConfig = getActualConfig()

    const parameters = {
      ...actualConfig,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': frontendUrl,
        ...actualConfig.headers,
        Authorization: `Bearer ${ForestClientUserSession.token}`,
      },
    }

    const actualURL = typeof url === 'string' ? url : url.value
    const controller = new AbortController()
    const asyncResponse = axios
      .request({
        ...parameters,
        url: actualURL,
        baseURL: backendUrl,
        signal: controller.signal,
      })
      .then((result) => {
        hasEverSucceeded = true
        response.value = result
        data.value = result.data

        // No error - default value
        error.value = defaultError
      })
      .catch((ex) => {
        // Reset response
        response.value = defaultResponse

        // Reset data, unless it has never changed. In that case, keep the initial provided data.
        if (hasEverSucceeded) {
          data.value = undefined
        }
        error.value = ex
        if (actualConfig.skipDefaultErrorHandling) {
          return
        }
        apiDataHandler.handleErrorDefault()
      })
      .finally(() => {
        loading.value = false
      })

    return {
      asyncResponse,
      controller,
    }
  }

  if (!getActualConfig().skip) {
    fetch()
  }

  const apiDataHandler = {
    response,
    error,
    data,
    loading,
    fetch,
    handleErrorDefault: () => handleErrorDefault(error.value),
  }

  return apiDataHandler
}

const useMethod = (method: string, url: string, body: unknown, config: any = {}): MethodHandler => {
  const responseBody: any = ref({})
  const response = ref<any>({})
  const error = ref<AxiosError>({})
  const loading = ref<boolean>(false)

  const parameters = {
    ...config,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': frontendUrl,
      ...config.headers,
      Authorization: `Bearer ${ForestClientUserSession.token}`,
    },
  }

  const fetch = async () => {
    loading.value = true
    try {
      const result = await axios.request({
        ...parameters,
        url,
        baseURL: backendUrl,
        method,
        data: body,
      })
      response.value = result
      responseBody.value = result.data
    } catch (ex: any) {
      error.value = ex
      if (config.skipDefaultErrorHandling) {
        return
      }
      apiDataHandler.handleErrorDefault()
    } finally {
      loading.value = false
    }
  }
  if (!config.skip) {
    fetch()
  }

  const apiDataHandler = {
    response,
    error,
    responseBody,
    loading,
    fetch,
    handleErrorDefault: () => handleErrorDefault(error.value),
  }

  return apiDataHandler
}

/**
 * Sends a POST request to the backend
 * @param url resource URI
 * @param body the body of the request
 * @param config axios configuration
 * @returns a series of parameters containing the data fetched, the response, the error and the loading status
 */
export const usePost = (url: string, body: unknown, config: any = {}): MethodHandler =>
  useMethod('POST', url, body, config)

/**
 * Sends a PATCH request to the backend using the JSON-Patch standard
 * @param url resource URI
 * @param body the body of the request
 * @param config axios configuration
 * @returns a series of parameters containing the data fetched, the response, the error and the loading status
 */
export const useJsonPatch = (url: string, body: unknown, config: any = {}): MethodHandler =>
  useMethod('PATCH', url, body, {
    ...config,
    headers: {
      ...config.headers,
      'Content-Type': 'application/json-patch+json',
    },
  })
