import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import {
  describeWmoWeatherCode,
  extractCurrentWeather,
  formatWeatherSummary,
  fetchWeatherSummary,
} from '@/services/weather'
import CheckinModal from '@/components/CheckinModal.vue'
import type { TurpostItem } from '@/composables/useTurposter'
import type { GoogleUser } from '@/composables/useAuth'

describe('weather service (Open-Meteo)', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  describe('describeWmoWeatherCode', () => {
    it('oversetter kjente WMO-koder til kortfattet norsk', () => {
      expect(describeWmoWeatherCode(0)).toBe('Klarvær')
      expect(describeWmoWeatherCode(2)).toBe('Delvis skyet')
      expect(describeWmoWeatherCode(45)).toBe('Tåke')
      expect(describeWmoWeatherCode(61)).toBe('Lett regn')
      expect(describeWmoWeatherCode(73)).toBe('Snø')
      expect(describeWmoWeatherCode(95)).toBe('Tordenvær')
    })

    it('returnerer null for ukjent WMO-kode', () => {
      expect(describeWmoWeatherCode(999)).toBeNull()
      expect(describeWmoWeatherCode(-1)).toBeNull()
    })
  })

  describe('extractCurrentWeather', () => {
    it('ekstraherer temperatur og værkode fra gyldig Open-Meteo-respons', () => {
      expect(
        extractCurrentWeather({
          current: {
            temperature_2m: 8.2,
            weather_code: 61,
          },
        }),
      ).toEqual({
        temperature: 8.2,
        weatherCode: 61,
      })
    })

    it('returnerer null for ugyldig eller manglende respons', () => {
      expect(extractCurrentWeather(null)).toBeNull()
      expect(extractCurrentWeather({})).toBeNull()
      expect(extractCurrentWeather({ current: {} })).toBeNull()
      expect(
        extractCurrentWeather({
          current: {
            temperature_2m: 999,
            weather_code: 250,
          },
        }),
      ).toBeNull()
    })
  })

  describe('formatWeatherSummary', () => {
    it('formaterer vær og temperatur med avsluttende mellomrom', () => {
      expect(formatWeatherSummary({ temperature: 8.2, weatherCode: 61 })).toBe('Lett regn, 8° C ')
      expect(formatWeatherSummary({ temperature: -3.6, weatherCode: 71 })).toBe('Lett snø, -4° C ')
      expect(formatWeatherSummary({ temperature: -0.2, weatherCode: 0 })).toBe('Klarvær, 0° C ')
    })

    it('håndterer kun temperatur eller kun værkode', () => {
      expect(formatWeatherSummary({ temperature: 12.4, weatherCode: null })).toBe('12° C ')
      expect(formatWeatherSummary({ temperature: null, weatherCode: 3 })).toBe('Overskyet ')
      expect(formatWeatherSummary({ temperature: null, weatherCode: null })).toBeNull()
    })
  })

  describe('fetchWeatherSummary', () => {
    it('henter og formaterer værdata fra Open-Meteo', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
        ok: true,
        json: async () => ({
          current: {
            temperature_2m: 7.8,
            weather_code: 61,
          },
        }),
      } as unknown as Response)

      const summary = await fetchWeatherSummary(60.3913, 5.3221)
      expect(summary).toBe('Lett regn, 8° C ')
      expect(fetchSpy).toHaveBeenCalledWith(
        'https://api.open-meteo.com/v1/forecast?latitude=60.3913&longitude=5.3221&current=temperature_2m,weather_code',
        expect.any(Object),
      )
    })

    it('returnerer null ved feil fra API eller nettverk', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue({
        ok: false,
        status: 503,
      } as unknown as Response)

      expect(await fetchWeatherSummary(60.3913, 5.3221)).toBeNull()

      vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Network error'))
      expect(await fetchWeatherSummary(60.3913, 5.3221)).toBeNull()
    })

    it('avbryter pent når externalSignal aborteres', async () => {
      const controller = new AbortController()
      vi.spyOn(globalThis, 'fetch').mockImplementation(
        (_url: RequestInfo | URL, opts?: RequestInit) => {
          const signal = opts?.signal
          return new Promise((_, reject) => {
            signal?.addEventListener('abort', () =>
              reject(new DOMException('Aborted', 'AbortError')),
            )
          })
        },
      )

      const promise = fetchWeatherSummary(60.3913, 5.3221, controller.signal)
      controller.abort()
      expect(await promise).toBeNull()
    })
  })
})

describe('CheckinModal – standard værbeskrivelse', () => {
  const mockTurpost: TurpostItem = {
    id: 'tp_weather',
    name: 'Ulriken',
    lat: 60.378,
    lng: 5.385,
    alt: 643,
  }

  const mockUser: GoogleUser = {
    userId: 'user_1',
    userName: 'Ola Nordmann',
    email: 'ola@example.com',
    avatarUrl: 'https://example.com/avatar.png',
    lastLogin: '2026-12-01T10:00:00.000Z',
  }

  beforeEach(() => {
    setActivePinia(createPinia())
    vi.restoreAllMocks()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('fyller inn kortfattet værbeskrivelse som default og setter markøren på slutten', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        current: {
          temperature_2m: 8.1,
          weather_code: 61,
        },
      }),
    } as unknown as Response)

    const wrapper = mount(CheckinModal, {
      attachTo: document.body,
      props: {
        isOpen: true,
        turpost: mockTurpost,
        user: mockUser,
      },
      global: {
        stubs: {
          teleport: true,
          WebcamCapture: true,
          CheckinVisibilitySelector: true,
          TrackPickerModal: true,
        },
      },
    })

    await flushPromises()

    const textarea = wrapper.find('#checkin-desc').element as HTMLTextAreaElement
    expect(textarea.value).toBe('Lett regn, 8° C ')
    expect(textarea.selectionStart).toBe('Lett regn, 8° C '.length)
    expect(textarea.selectionEnd).toBe('Lett regn, 8° C '.length)
    expect(document.activeElement).toBe(textarea)

    wrapper.unmount()
  })

  it('overskriver ikke teksten dersom brukeren allerede har begynt å skrive', async () => {
    let resolveFetch: (value: Response) => void = () => {}
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve
        }),
    )

    const wrapper = mount(CheckinModal, {
      props: {
        isOpen: true,
        turpost: mockTurpost,
        user: mockUser,
      },
      global: {
        stubs: {
          teleport: true,
          WebcamCapture: true,
          CheckinVisibilitySelector: true,
          TrackPickerModal: true,
        },
      },
    })

    const textareaWrapper = wrapper.find('#checkin-desc')
    await textareaWrapper.setValue('Fantastisk utsikt!')
    await textareaWrapper.trigger('input')

    resolveFetch({
      ok: true,
      json: async () => ({
        current: {
          temperature_2m: 4.0,
          weather_code: 0,
        },
      }),
    } as unknown as Response)

    await flushPromises()

    const textarea = textareaWrapper.element as HTMLTextAreaElement
    expect(textarea.value).toBe('Fantastisk utsikt!')

    wrapper.unmount()
  })

  it('lar tekstfeltet være tomt dersom væroppslaget feiler', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Offline'))

    const wrapper = mount(CheckinModal, {
      props: {
        isOpen: true,
        turpost: mockTurpost,
        user: mockUser,
      },
      global: {
        stubs: {
          teleport: true,
          WebcamCapture: true,
          CheckinVisibilitySelector: true,
          TrackPickerModal: true,
        },
      },
    })

    await flushPromises()

    const textarea = wrapper.find('#checkin-desc').element as HTMLTextAreaElement
    expect(textarea.value).toBe('')

    wrapper.unmount()
  })
})
