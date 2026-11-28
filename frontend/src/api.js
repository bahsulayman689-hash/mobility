export class ApiError extends Error {
  constructor(message, status = null) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

export async function apiRequest(path, { method = 'GET', body, signal } = {}) {
  let response
  try {
    response = await fetch(`/api${path}`, {
      method,
      signal,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch (error) {
    if (error.name === 'AbortError') throw error
    throw new ApiError('Cannot reach the SafeMove service. Check that the local backend is running.')
  }

  if (response.status === 204) return null

  const text = await response.text()
  let result
  if (text) {
    try {
      result = JSON.parse(text)
    } catch {
      throw new ApiError('The SafeMove service returned an unreadable response.', response.status)
    }
  }

  if (!response.ok) {
    const detail = result && typeof result.detail === 'string'
      ? result.detail
      : `The request failed with status ${response.status}.`
    throw new ApiError(detail, response.status)
  }

  if (result === undefined) {
    throw new ApiError('The SafeMove service returned an empty response.', response.status)
  }

  return result
}
