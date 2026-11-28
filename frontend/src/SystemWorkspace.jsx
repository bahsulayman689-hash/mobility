import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  Accessibility,
  AlertCircle,
  Bus,
  Check,
  ChevronDown,
  CircleDollarSign,
  ExternalLink,
  LocateFixed,
  MapPin,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
  Wallet,
} from 'lucide-react'
import { CircleMarker, MapContainer, Popup, TileLayer, useMapEvents } from 'react-leaflet'
import { QRCodeSVG } from 'qrcode.react'
import { apiRequest } from './api'
import './SystemWorkspace.css'

const factorLabels = {
  safety: 'Safety',
  accessibility: 'Accessibility',
  affordability: 'Affordability',
  time: 'Travel time',
}

const severityLabels = ['', 'Low', 'Moderate', 'High', 'Very high', 'Critical']

function SectionHeader({ kicker, title, description }) {
  return (
    <div className="workspace-heading">
      <div>
        <p className="workspace-kicker">{kicker}</p>
        <h2>{title}</h2>
      </div>
      {description && <p className="workspace-heading-description">{description}</p>}
    </div>
  )
}

class ServiceUnavailableError extends Error {}

async function requestWorkspaceData() {
  let health
  try {
    health = await apiRequest('/health')
  } catch (error) {
    throw new ServiceUnavailableError(error.message)
  }

  const [hazardData, dashboardData, rideData, requestsData, safetyData] = await Promise.all([
    apiRequest('/hazards/map?limit=1000'),
    apiRequest('/analytics/summary'),
    apiRequest('/rides'),
    apiRequest('/rides/requests'),
    apiRequest('/safety/guidance'),
  ])
  const paymentConfig = await apiRequest('/payments/config')
  return {
    health,
    hazards: hazardData.items,
    summary: dashboardData,
    availability: rideData,
    rideRequests: requestsData.items,
    guidance: safetyData,
    paymentConfig,
  }
}

function MapClickPicker({ onChoose }) {
  useMapEvents({
    click(event) {
      onChoose(event.latlng)
    },
  })
  return null
}

function ReportsMap({ hazards, onChoose, selectedLocation }) {
  return (
    <div className="system-map">
      <MapContainer
        center={[13.4549, -16.579]}
        zoom={12}
        minZoom={5}
        maxZoom={18}
        scrollWheelZoom
        aria-label="OpenStreetMap of Greater Banjul with SafeMove community reports"
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <MapClickPicker onChoose={onChoose} />
        {hazards.map((hazard) => (
          <CircleMarker
            key={hazard.id}
            center={[hazard.latitude, hazard.longitude]}
            radius={8}
            pathOptions={{
              color: '#fffefa',
              fillColor: hazard.severity >= 4 ? '#b54637' : '#167c74',
              fillOpacity: 0.94,
              weight: 2,
            }}
          >
            <Popup>
              <strong>{hazard.hazard_type}</strong>
              <br />
              Severity reported: {severityLabels[hazard.severity]} ({hazard.severity}/5)
              <br />
              Status: unverified community report
              <br />
              {hazard.location_name || `${hazard.latitude.toFixed(5)}, ${hazard.longitude.toFixed(5)}`}
            </Popup>
          </CircleMarker>
        ))}
        {selectedLocation && (
          <CircleMarker
            center={[selectedLocation.lat, selectedLocation.lng]}
            radius={7}
            pathOptions={{ color: '#fffefa', fillColor: '#e4a948', fillOpacity: 1, weight: 2 }}
          >
            <Popup>Selected report location · Not submitted</Popup>
          </CircleMarker>
        )}
      </MapContainer>
    </div>
  )
}

function HazardReportForm({
  onSaved,
  coordinates,
  onLocationSelected,
  onCoordinateChange,
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  function chooseCoordinates(latitude, longitude, message) {
    onCoordinateChange('latitude', latitude.toFixed(6))
    onCoordinateChange('longitude', longitude.toFixed(6))
    onLocationSelected({ lat: latitude, lng: longitude })
    setNotice(message)
    setError('')
  }

  function requestLocation() {
    setError('')
    setNotice('')
    if (!navigator.geolocation) {
      setError('Location access is unavailable in this browser. Click the map or enter coordinates.')
      return
    }

    navigator.geolocation.getCurrentPosition(
      (position) => chooseCoordinates(
        position.coords.latitude,
        position.coords.longitude,
        'Location selected. Review the coordinates before you submit.',
      ),
      (locationError) => {
        const messages = {
          1: 'Location permission was denied. Click the map or enter coordinates instead.',
          2: 'Your location could not be determined. Click the map or enter coordinates instead.',
          3: 'Location lookup timed out. Click the map or enter coordinates instead.',
        }
        setError(messages[locationError.code] || 'Location lookup failed. Click the map or enter coordinates instead.')
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
    )
  }

  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setNotice('')
    const form = event.currentTarget
    const data = new FormData(form)
    try {
      const report = await apiRequest('/hazards', {
        method: 'POST',
        body: {
          hazard_type: data.get('hazard_type'),
          description: data.get('description'),
          severity: Number(data.get('severity')),
          affected_road_users: data.get('affected_road_users'),
          location_name: data.get('location_name') || null,
          latitude: Number(coordinates.latitude),
          longitude: Number(coordinates.longitude),
        },
      })
      setNotice(`Report #${report.id} saved. It is still unverified and is visible to this local SafeMove installation.`)
      onCoordinateChange('latitude', '')
      onCoordinateChange('longitude', '')
      form.reset()
      onSaved()
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="system-card report-form" id="report" onSubmit={submit}>
      <div className="card-title-row">
        <span className="card-icon warning"><ShieldAlert size={20} /></span>
        <div><p className="system-label">SAFEROAD INTELLIGENCE</p><h3>Report a road concern</h3></div>
      </div>
      <p className="system-help">Reports are saved locally and remain unverified. A report is not an emergency alert.</p>

      <label htmlFor="hazard-type">Concern</label>
      <div className="system-select">
        <select id="hazard-type" name="hazard_type" required defaultValue="">
          <option value="" disabled>Select a road concern</option>
          <option>Pothole or damaged surface</option>
          <option>Flooding</option>
          <option>Broken or blocked sidewalk</option>
          <option>Dangerous crossing</option>
          <option>Poor lighting</option>
          <option>Road obstruction</option>
          <option>Other road hazard</option>
        </select>
        <ChevronDown size={16} aria-hidden="true" />
      </div>

      <label htmlFor="hazard-description">What did you observe?</label>
      <textarea id="hazard-description" name="description" rows="3" minLength="8" maxLength="2000" required placeholder="Describe the issue without including private information." />

      <div className="system-form-row">
        <div>
          <label htmlFor="hazard-severity">Your severity assessment</label>
          <div className="system-select">
            <select id="hazard-severity" name="severity" defaultValue="3">
              <option value="1">1 · Low</option><option value="2">2 · Moderate</option>
              <option value="3">3 · High</option><option value="4">4 · Very high</option>
              <option value="5">5 · Critical</option>
            </select>
            <ChevronDown size={16} aria-hidden="true" />
          </div>
        </div>
        <div>
          <label htmlFor="road-users">People affected</label>
          <div className="system-select">
            <select id="road-users" name="affected_road_users" defaultValue="All road users">
              <option>All road users</option><option>Pedestrians</option>
              <option>Cyclists</option><option>Wheelchair users</option>
              <option>Children</option><option>Older adults</option><option>Other</option>
            </select>
            <ChevronDown size={16} aria-hidden="true" />
          </div>
        </div>
      </div>

      <label htmlFor="hazard-place">Nearby place <span className="optional-label">optional</span></label>
      <input id="hazard-place" name="location_name" maxLength="120" placeholder="A nearby landmark or road" />

      <div className="coordinate-heading">
        <div><label htmlFor="report-latitude">Report location</label><p>Click the map, use your device location, or enter coordinates.</p></div>
        <button className="text-action" type="button" onClick={requestLocation}><LocateFixed size={15} /> Use my location</button>
      </div>
      <div className="coordinate-inputs">
        <div><label className="visually-hidden" htmlFor="report-latitude">Latitude</label><input id="report-latitude" inputMode="decimal" type="number" step="any" min="-90" max="90" value={coordinates.latitude} onChange={(event) => onCoordinateChange('latitude', event.target.value)} placeholder="Latitude" required /></div>
        <div><label className="visually-hidden" htmlFor="report-longitude">Longitude</label><input id="report-longitude" inputMode="decimal" type="number" step="any" min="-180" max="180" value={coordinates.longitude} onChange={(event) => onCoordinateChange('longitude', event.target.value)} placeholder="Longitude" required /></div>
      </div>
      {error && <p className="system-message error" role="alert"><AlertCircle size={16} />{error}</p>}
      {notice && <p className="system-message success" role="status"><Check size={16} />{notice}</p>}
      <button className="system-button" type="submit" disabled={busy}>
        {busy ? 'Saving report…' : 'Save unverified report'} <MapPin size={16} />
      </button>
      <p className="privacy-note">Precise coordinates are stored in the local database with the report. Your location is requested only when you choose “Use my location.”</p>
    </form>
  )
}

function HazardList({ hazards, onDelete, busy, hasFilters }) {
  if (!hazards.length) {
    return <p className="empty-state">{hasFilters ? 'No saved reports match these filters.' : 'No road reports yet. Reports saved here will remain visible after a page refresh.'}</p>
  }
  return (
    <div className="records-list">
      {hazards.map((hazard) => (
        <article className="record-row" key={hazard.id}>
          <span className={`severity-mark severity-${hazard.severity}`} aria-label={`Self-assessed severity ${hazard.severity} of 5`} />
          <div className="record-main">
            <strong>{hazard.hazard_type}</strong>
            <p className="record-description">{hazard.description}</p>
            <p>{hazard.location_name || `${hazard.latitude.toFixed(4)}, ${hazard.longitude.toFixed(4)}`} · <span className="unverified">Unverified</span></p>
          </div>
          <button type="button" className="icon-action" disabled={busy} onClick={() => onDelete(hazard.id)} aria-label={`Delete report ${hazard.id}`} title="Delete saved report"><Trash2 size={16} /></button>
        </article>
      ))}
    </div>
  )
}

function LocalDataTools({ onRestored }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function exportBackup() {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const backup = await apiRequest('/backup')
      const file = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(file)
      const link = document.createElement('a')
      link.href = url
      link.download = `safemove-backup-${new Date().toISOString().slice(0, 10)}.json`
      link.click()
      URL.revokeObjectURL(url)
      setNotice('Backup downloaded. It contains precise report locations and ride request details; store it somewhere private.')
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy(false)
    }
  }

  async function restoreBackup(event) {
    const input = event.currentTarget
    const file = input.files?.[0]
    if (!file) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      if (file.size > 20 * 1024 * 1024) {
        throw new Error('Backup file is too large. Choose a file smaller than 20 MB.')
      }
      const backup = JSON.parse(await file.text())
      if (!backup || typeof backup !== 'object' || backup.version !== 1) {
        throw new Error('This backup version is not supported.')
      }
      const result = await apiRequest('/backup/restore', { method: 'POST', body: backup })
      await onRestored()
      setNotice(`Backup merged: ${result.imported_hazards} report(s) and ${result.imported_ride_requests} ride interest(s) added; ${result.skipped_duplicates} duplicate(s) skipped. Existing records were kept.`)
    } catch (restoreError) {
      setError(restoreError instanceof SyntaxError ? 'The selected file is not valid JSON.' : restoreError.message)
    } finally {
      input.value = ''
      setBusy(false)
    }
  }

  return (
    <section className="local-data-tools" aria-labelledby="data-tools-title">
      <div>
        <p className="system-label">PORTABLE LOCAL DATA</p>
        <h3 id="data-tools-title">Keep a private backup.</h3>
        <p>Export saved reports and ride interests, or merge a SafeMove JSON backup. Restoring keeps existing data and skips duplicates.</p>
      </div>
      <div className="data-tool-actions">
        <button className="secondary-button" type="button" onClick={exportBackup} disabled={busy}>
          {busy ? 'Working…' : 'Download backup'}
        </button>
        <label className={`secondary-button file-button${busy ? ' disabled' : ''}`}>
          Merge backup
          <input type="file" accept=".json,application/json" onChange={restoreBackup} disabled={busy} />
        </label>
      </div>
      {error && <p className="system-message error" role="alert"><AlertCircle size={16} />{error}</p>}
      {notice && <p className="system-message success" role="status"><Check size={16} />{notice}</p>}
    </section>
  )
}

function JourneyCompareForm() {
  const [results, setResults] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [priorities, setPriorities] = useState({ safety: 3, accessibility: 3, affordability: 3, time: 2 })
  const [options, setOptions] = useState([
    { key: 'option-a', name: 'Option 1' },
    { key: 'option-b', name: 'Option 2' },
  ])
  const nextOptionId = useRef(3)
  const [profileStorage] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('safemove-journey-profiles') || '[]')
      if (!Array.isArray(saved)) {
        return { profiles: [], message: 'Saved journey profiles were not in a supported format.' }
      }
      const validProfiles = saved.filter((profile) => (
        typeof profile?.name === 'string'
        && profile.name.trim().length > 0
        && profile.name.length <= 40
        && Object.keys(factorLabels).every((factor) => (
          Number.isInteger(profile.priorities?.[factor])
          && profile.priorities[factor] >= 0
          && profile.priorities[factor] <= 5
        ))
        && Object.keys(factorLabels).some((factor) => profile.priorities[factor] > 0)
      ))
      return {
        profiles: validProfiles,
        message: validProfiles.length === saved.length ? '' : 'Some saved journey profiles were invalid and were ignored.',
      }
    } catch {
      return { profiles: [], message: 'Saved journey profiles could not be read from this browser.' }
    }
  })
  const [profiles, setProfiles] = useState(profileStorage.profiles)
  const [profileName, setProfileName] = useState('')
  const [selectedProfile, setSelectedProfile] = useState('')
  const [profileMessage, setProfileMessage] = useState(profileStorage.message)

  function persistProfiles(nextProfiles, message) {
    try {
      localStorage.setItem('safemove-journey-profiles', JSON.stringify(nextProfiles))
      setProfiles(nextProfiles)
      setProfileMessage(message)
      return true
    } catch {
      setProfileMessage('Journey profiles could not be saved in this browser.')
      return false
    }
  }

  function saveProfile() {
    const name = profileName.trim()
    if (!name) {
      setProfileMessage('Enter a name for this journey profile.')
      return
    }
    const profile = { name, priorities }
    const nextProfiles = [
      ...profiles.filter((saved) => saved.name.toLowerCase() !== name.toLowerCase()),
      profile,
    ]
    if (persistProfiles(nextProfiles, `“${name}” saved in this browser.`)) {
      setSelectedProfile(name)
    }
  }

  function applyProfile(name) {
    setSelectedProfile(name)
    const profile = profiles.find((saved) => saved.name === name)
    if (!profile) return
    setPriorities(profile.priorities)
    setProfileName(profile.name)
    setProfileMessage(`Applied “${profile.name}”.`)
  }

  function deleteProfile() {
    const profileDeleted = persistProfiles(
      profiles.filter((profile) => profile.name !== selectedProfile),
      'Journey profile deleted from this browser.',
    )
    if (profileDeleted) {
      setSelectedProfile('')
      setProfileName('')
    }
  }

  function addOption() {
    const id = nextOptionId.current
    nextOptionId.current += 1
    setOptions((current) => [...current, { key: `option-${id}`, name: `Option ${id}` }])
    setResults(null)
  }

  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setResults(null)
    const data = new FormData(event.currentTarget)
    const readScores = (prefix) => Object.fromEntries(
      Object.keys(factorLabels).map((factor) => {
        const value = data.get(`${prefix}-${factor}`)
        return [factor, value === '' ? null : Number(value)]
      }),
    )
    if (Object.values(priorities).every((value) => value === 0)) {
      setError('Set a non-zero priority for at least one factor.')
      setBusy(false)
      return
    }
    const candidates = options.map(({ key }) => ({
      name: data.get(`${key}-name`),
      scores: readScores(key),
    }))
    const emptyCandidate = candidates.find((candidate) => (
      Object.values(candidate.scores).every((score) => score === null)
    ))
    if (emptyCandidate) {
      setError(`${emptyCandidate.name} needs at least one assessed factor.`)
      setBusy(false)
      return
    }

    try {
      const response = await apiRequest('/routes/compare', {
        method: 'POST',
        body: {
          priorities,
          candidates,
        },
      })
      setResults(response)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="system-section" id="routes" aria-labelledby="route-title">
      <SectionHeader kicker="ACCESSROUTE · JOURNEY EQUITY ENGINE" title="Compare options you know" description="Enter your own candidate assessments. SafeMove calculates a transparent weighted comparison; it does not fetch routes or independently verify conditions." />
      <div className="journey-layout">
        <form className="system-card journey-form" onSubmit={submit}>
          <div className="factor-priorities">
            <h3>What matters to you?</h3>
            <p className="system-help">Priority weight: 0 = not considered, 5 = most important.</p>
            <div className="profile-controls">
              <label htmlFor="journey-profile">Saved profiles
                <select id="journey-profile" value={selectedProfile} onChange={(event) => applyProfile(event.target.value)}>
                  <option value="">Choose a profile</option>
                  {profiles.map((profile) => <option value={profile.name} key={profile.name}>{profile.name}</option>)}
                </select>
              </label>
              <label htmlFor="journey-profile-name">Save current priorities
                <input id="journey-profile-name" maxLength="40" value={profileName} onChange={(event) => setProfileName(event.target.value)} placeholder="e.g. Step-free journey" />
              </label>
              <div className="profile-actions">
                <button className="text-action" type="button" onClick={saveProfile}>Save profile</button>
                <button className="text-action" type="button" onClick={deleteProfile} disabled={!selectedProfile}>Delete selected</button>
              </div>
            </div>
            {profileMessage && <p className="profile-message" role="status">{profileMessage}</p>}
            <div className="priority-grid">
              {Object.entries(factorLabels).map(([key, label]) => (
                <label key={key} htmlFor={`priority-${key}`}>{label}
                  <select id={`priority-${key}`} name={`priority-${key}`} value={priorities[key]} onChange={(event) => setPriorities((current) => ({ ...current, [key]: Number(event.target.value) }))}>
                    {[0, 1, 2, 3, 4, 5].map((value) => <option value={value} key={value}>{value}</option>)}
                  </select>
                </label>
              ))}
            </div>
          </div>
          <div className="candidate-grid">
            {options.map(({ key, name }, index) => (
              <fieldset className="candidate-card" key={key}>
                <legend>Option {index + 1}</legend>
                {options.length > 2 && <button className="remove-option" type="button" onClick={() => {
                  setOptions((current) => current.filter((option) => option.key !== key))
                  setResults(null)
                }} aria-label={`Remove ${name}`}>Remove</button>}
                <label htmlFor={`${key}-name`}>Name your option</label>
                <input id={`${key}-name`} name={`${key}-name`} maxLength="80" defaultValue={name} required />
                {Object.entries(factorLabels).map(([factor, label]) => (
                  <label className="factor-select-label" htmlFor={`${key}-${factor}`} key={factor}>
                    {label}
                    <select id={`${key}-${factor}`} name={`${key}-${factor}`} defaultValue="">
                      <option value="">Unknown / not assessed</option>
                      {[0, 20, 40, 60, 80, 100].map((value) => <option key={value} value={value}>{value} / 100</option>)}
                    </select>
                  </label>
                ))}
              </fieldset>
            ))}
          </div>
          {options.length < 5 && <button className="text-action add-option" type="button" onClick={addOption}>+ Add another option ({options.length}/5)</button>}
          {error && <p className="system-message error" role="alert"><AlertCircle size={16} />{error}</p>}
          <button className="system-button" type="submit" disabled={busy}>{busy ? 'Comparing…' : 'Compare my options'} <Activity size={16} /></button>
          {results && (
            <div className="comparison-results" role="status">
              <h3>Weighted suitability comparison</h3>
              {results.results.map((result, index) => (
                <article className="comparison-row" key={result.name}>
                  <div className="comparison-row-heading">
                    <strong>{index + 1}. {result.name}</strong>
                    <b>{result.score}<small> / 100</small></b>
                  </div>
                  <div className="comparison-meter"><span style={{ width: `${result.score}%` }} /></div>
                  <p>Data coverage: {result.coverage_percent}% · Included: {result.factors_included.join(', ') || 'None'}</p>
                  {result.unknown_factors.length > 0 && <p>Unknown factors: {result.unknown_factors.join(', ')}.</p>}
                </article>
              ))}
              <p className="privacy-note">{results.explanation}</p>
            </div>
          )}
        </form>
        <aside className="system-card integrity-card">
          <span className="card-icon sage"><Accessibility size={20} /></span>
          <p className="system-label">TRANSPARENT BY DESIGN</p>
          <h3>Unknown means unknown.</h3>
          <p>Scores use only factors you assess and prioritize. Missing access, safety, cost, or time information is not silently treated as good or bad.</p>
          <p>Compare candidates you already know. This tool is not turn-by-turn navigation, a safety guarantee, or a validated mobility model.</p>
        </aside>
      </div>
    </section>
  )
}

function FareEstimator({ onEstimate }) {
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setResult(null)
    const data = new FormData(event.currentTarget)
    try {
      const fareResult = await apiRequest('/fares/estimate', {
        method: 'POST',
        body: {
          distance_km: data.get('distance_km'),
          rate_per_km_gmd: data.get('rate_per_km_gmd'),
          base_fare_gmd: data.get('base_fare_gmd') || '0',
          passenger_count: Number(data.get('passenger_count')),
        },
      })
      setResult(fareResult)
      onEstimate?.({
        result: fareResult,
        inputs: {
          distance_km: data.get('distance_km'),
          rate_per_km_gmd: data.get('rate_per_km_gmd'),
          base_fare_gmd: data.get('base_fare_gmd') || '0',
          passenger_count: Number(data.get('passenger_count')),
        },
      })
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="system-section" id="fare" aria-labelledby="fare-title">
      <SectionHeader kicker="FAIRFARE · PASSENGER COST ESTIMATES" title="Make your own estimate" description="Use a rate you supply from a provider or your own planning assumptions. SafeMove does not have verified local fares." />
      <div className="system-card fare-card">
        <form className="fare-form" onSubmit={submit}>
          <label htmlFor="fare-distance">Distance (km)<input id="fare-distance" name="distance_km" type="number" min="0.01" max="1000" step="0.01" placeholder="e.g. 8.5" required /></label>
          <label htmlFor="fare-rate">Your rate per km (D)<input id="fare-rate" name="rate_per_km_gmd" type="number" min="0" max="10000" step="0.01" placeholder="Enter a rate" required /></label>
          <label htmlFor="fare-base">Base fare (D)<input id="fare-base" name="base_fare_gmd" type="number" min="0" max="10000" step="0.01" defaultValue="0" /></label>
          <label htmlFor="fare-passengers">Passengers<input id="fare-passengers" name="passenger_count" type="number" min="1" max="12" step="1" defaultValue="1" required /></label>
          <button className="system-button" type="submit" disabled={busy}>{busy ? 'Calculating…' : 'Calculate estimate'} <CircleDollarSign size={16} /></button>
        </form>
        {error && <p className="system-message error" role="alert"><AlertCircle size={16} />{error}</p>}
        {result && (
          <div className="fare-result" role="status">
            <span className="system-label">ESTIMATE · NOT A QUOTE</span>
            <div className="fare-total"><strong>D {result.total_estimate_gmd}</strong><span>total journey estimate</span></div>
            <p>About <b>D {result.per_passenger_estimate_gmd}</b> per passenger</p>
            <p className="fare-formula">{result.formula}</p>
            <p className="privacy-note">{result.caveat}</p>
          </div>
        )}
      </div>
    </section>
  )
}

function RideRequestForm({ requests, availability, paymentConfig, fareEstimate, onCreated, onDelete }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [paymentState, setPaymentState] = useState('idle')
  const [checkout, setCheckout] = useState(null)
  const [paymentResult, setPaymentResult] = useState(null)
  const [polling, setPolling] = useState(false)
  const rideFormRef = useRef(null)

  function startFreshRequest() {
    rideFormRef.current?.reset()
    setPaymentState('idle')
    setCheckout(null)
    setPaymentResult(null)
    setError('')
    setNotice('')
  }

  async function checkPayment(paymentId) {
    setPolling(true)
    setError('')
    try {
      const result = await apiRequest(`/payments/${paymentId}`)
      setPaymentResult(result)
      if (result.status === 'paid') {
        setPaymentState('paid')
        setNotice(result.message || 'Wave confirmed your payment.')
        onCreated()
      } else if (result.status === 'failed' || result.status === 'expired') {
        setPaymentState(result.status)
      } else {
        setPaymentState('pending')
      }
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setPolling(false)
    }
  }

  async function submit(event) {
    event.preventDefault()
    if (busy || paymentState === 'pending' || paymentState === 'paid') return
    const form = event.currentTarget
    const data = new FormData(form)
    setBusy(true)
    setError('')
    setNotice('')
    const rideRequest = {
      origin: data.get('origin'),
      destination: data.get('destination'),
      departure_time: data.get('departure_time') || null,
      passenger_count: Number(data.get('passenger_count')),
      accessibility_needs: data.get('accessibility_needs') || null,
    }
    try {
      if (paymentConfig?.enabled) {
        if (!fareEstimate?.inputs || !fareEstimate.result) {
          throw new Error('Calculate a valid FairFare estimate before starting Wave checkout.')
        }
        if (Number(fareEstimate.inputs.passenger_count) !== rideRequest.passenger_count) {
          throw new Error('The FairFare passenger count must match the ride form passenger count.')
        }
        const payment = await apiRequest('/payments/wave/checkout', {
          method: 'POST',
          body: {
            ride_request: rideRequest,
            fare: {
              distance_km: fareEstimate.inputs.distance_km,
              rate_per_km_gmd: fareEstimate.inputs.rate_per_km_gmd,
              base_fare_gmd: fareEstimate.inputs.base_fare_gmd,
              passenger_count: fareEstimate.inputs.passenger_count,
            },
          },
        })
        setCheckout(payment)
        setPaymentResult(payment)
        setPaymentState(payment.status === 'pending' ? 'pending' : payment.status)
      } else {
        const request = await apiRequest('/rides/request', {
          method: 'POST',
          body: rideRequest,
        })
        form.reset()
        setPaymentState('idle')
        setNotice(`Local interest saved as unpaid/not booked (Request #${request.id}). ${paymentConfig?.message || 'Wave payment is disabled; no payment was taken.'} No ride was dispatched.`)
        onCreated()
      }
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="system-section" id="rides" aria-labelledby="rides-title">
      <SectionHeader kicker="COMMUNITYRIDE · LOCAL REQUEST REGISTER" title="Coordinate with your community" description="Record an interest in shared transport. No transport operator is connected, so requests are not sent, matched, or dispatched." />
      {availability && <p className="system-banner notice-banner"><Bus size={17} />{availability.message}</p>}
      <div className="ride-layout">
        <form ref={rideFormRef} className="system-card ride-form" onSubmit={submit}>
          <h3>Save a ride interest</h3>
          {paymentConfig?.enabled ? (
            <div className="payment-config-note">
              <Wallet size={16} />
              <p><strong>Wave checkout</strong> · one central merchant wallet · amount in GMD. No ride request is created until Wave payment is confirmed by the backend.</p>
            </div>
          ) : (
            <div className="payment-config-note local-payment-note">
              <ShieldAlert size={16} />
              <p><strong>Unpaid / not booked.</strong> {paymentConfig?.message || 'Wave payment is disabled. This saves a local interest only.'} No ride was dispatched.</p>
            </div>
          )}
          {paymentState !== 'idle' && (
            <div className={`payment-status-panel ${paymentState}`} role="status" aria-live="polite">
              {paymentState === 'pending' && (
                <>
                  <p className="payment-status-kicker">PAYMENT PENDING</p>
                  <div className="payment-status-heading"><strong>D {checkout?.amount || paymentResult?.amount || fareEstimate?.result?.total_estimate_gmd || '—'}</strong><span>{checkout?.currency || 'GMD'}</span></div>
                  <p>Open the trusted Wave checkout below, complete payment in the central merchant wallet, then check the backend-confirmed status.</p>
                  {checkout?.wave_launch_url && (
                    <div className="wave-checkout-qr">
                      <div className="wave-qr-frame">
                        <QRCodeSVG
                          value={checkout.wave_launch_url}
                          size={200}
                          level="M"
                          marginSize={4}
                          fgColor="#102c3b"
                          bgColor="#ffffff"
                          title="QR code for this pending Wave checkout"
                        />
                      </div>
                      <div className="wave-qr-actions">
                        <p className="wave-qr-instruction">Scan with your phone to open this pending checkout.</p>
                        <a className="payment-launch-link" href={checkout.wave_launch_url} target="_blank" rel="noopener noreferrer">
                          Open Wave checkout <ExternalLink size={15} />
                        </a>
                      </div>
                    </div>
                  )}
                  <button className="secondary-button" type="button" onClick={() => checkPayment(checkout?.payment_id)} disabled={!checkout?.payment_id || polling}>
                    {polling ? 'Checking payment…' : 'Check payment'}
                  </button>
                  <p className="payment-caveat">A browser redirect or link opening is not proof of payment. SafeMove waits for Wave confirmation.</p>
                </>
              )}
              {paymentState === 'paid' && (
                <>
                  <p className="payment-status-kicker">PAYMENT CONFIRMED</p>
                  <div className="payment-status-heading"><strong>D {paymentResult?.amount || checkout?.amount}</strong><span>GMD</span></div>
                  <p>{paymentResult?.message || 'Wave confirmed your payment.'}</p>
                  <p className="payment-confirmation">Transaction: {paymentResult?.transaction_id || 'Confirmed'} · Ride request: {paymentResult?.ride_request_id || 'Created'}</p>
                  <button
                    className="secondary-button confirmed-reset-button"
                    type="button"
                    onClick={startFreshRequest}
                    aria-label="Clear this confirmed payment and start a fresh ride interest"
                  >
                    Create another ride interest
                  </button>
                </>
              )}
              {(paymentState === 'failed' || paymentState === 'expired') && (
                <>
                  <p className="payment-status-kicker">{paymentState === 'expired' ? 'PAYMENT EXPIRED' : 'PAYMENT FAILED'}</p>
                  <p>{paymentResult?.message || 'Wave did not confirm this payment. No ride request was created.'}</p>
                  <p className="payment-caveat">Review the ride details above, then submit again to create a new checkout.</p>
                </>
              )}
            </div>
          )}
          <div className="ride-form-grid">
            <label htmlFor="ride-origin">Starting place<input id="ride-origin" name="origin" minLength="2" maxLength="120" placeholder="Town or landmark" required /></label>
            <label htmlFor="ride-destination">Destination<input id="ride-destination" name="destination" minLength="2" maxLength="120" placeholder="Town or landmark" required /></label>
            <label htmlFor="ride-departure">Preferred departure<input id="ride-departure" name="departure_time" type="datetime-local" /></label>
            <label htmlFor="ride-count">Passengers<input id="ride-count" name="passenger_count" type="number" min="1" max="12" defaultValue="1" required /></label>
          </div>
          <label htmlFor="ride-access">Accessibility requirements <span className="optional-label">optional</span></label>
          <textarea id="ride-access" name="accessibility_needs" rows="2" maxLength="1000" placeholder="Share only the information needed for planning." />
          <p className="privacy-note">Request details are stored on this computer so you can review or delete them. No driver sees this information.</p>
          {error && <p className="system-message error" role="alert"><AlertCircle size={16} />{error}</p>}
          {notice && <p className="system-message success" role="status"><Check size={16} />{notice}</p>}
          <button className="system-button" type="submit" disabled={busy || paymentState === 'pending' || paymentState === 'paid'}>
            {busy ? 'Processing…' : paymentState === 'paid' ? 'Payment confirmed — ride request created' : paymentConfig?.enabled ? 'Continue to Wave checkout' : 'Save local request — unpaid'}
            {paymentConfig?.enabled ? <Wallet size={16} /> : <Users size={16} />}
          </button>
        </form>
        <div className="system-card requests-card">
          <div className="card-title-row"><span className="card-icon sage"><Bus size={19} /></span><div><p className="system-label">LOCAL REGISTER</p><h3>Saved ride interests <span className="count-badge">{requests.length}</span></h3></div></div>
          {requests.length ? requests.map((request) => (
            <article className="ride-record" key={request.id}>
              <div><strong>{request.origin} <span>→</span> {request.destination}</strong><p>{request.passenger_count} passenger(s) · recorded, not dispatched</p>{request.accessibility_needs && <p>Access request: {request.accessibility_needs}</p>}</div>
              <button type="button" className="icon-action" onClick={() => onDelete(request.id)} aria-label={`Delete ride request ${request.id}`} title="Delete saved request"><Trash2 size={16} /></button>
            </article>
          )) : <p className="empty-state">No saved requests yet.</p>}
        </div>
      </div>
    </section>
  )
}

function SafetyGuidance({ guidance }) {
  return (
    <section className="system-section" id="safety" aria-labelledby="safety-title">
      <SectionHeader kicker="SAFEASSIST · INFORMED TRAVEL" title="Safety information, not emergency dispatch" description="SafeAssist is informational. There is no live trip tracking, emergency messaging, trusted-contact service, or dispatch connection in this release." />
      <div className="system-card safety-card">
        <div className="card-title-row"><span className="card-icon warning"><ShieldCheck size={19} /></span><div><p className="system-label">GENERAL TRAVEL GUIDANCE</p><h3>Plan with care</h3></div></div>
        {!guidance ? <p className="empty-state">Safety guidance is unavailable until the service connects.</p> : (
          <ul className="guidance-list">
            {guidance.steps.map((step) => <li key={step}><Check size={16} />{step}</li>)}
          </ul>
        )}
        <p className="safety-disclaimer">{guidance?.service_status || 'SafeMove 360 is not an emergency service.'} Do not rely on this prototype for urgent assistance.</p>
      </div>
    </section>
  )
}

function ActivityChart({ points }) {
  const maximum = Math.max(
    1,
    ...points.map((point) => point.hazards + point.ride_requests),
  )

  return (
    <div className="activity-chart">
      <div className="activity-chart-heading">
        <div><h3>Local activity over time</h3><p>Records created each month · latest 12 months</p></div>
        <div className="activity-legend">
          <span><i className="activity-key hazards-key" />Road reports</span>
          <span><i className="activity-key rides-key" />Ride interests</span>
        </div>
      </div>
      <ol className="activity-bars">
        {points.map((point) => {
          const label = new Intl.DateTimeFormat(undefined, { month: 'short' }).format(new Date(`${point.month}-01T00:00:00`))
          const total = point.hazards + point.ride_requests
          return (
            <li key={point.month} aria-label={`${point.month}: ${point.hazards} reports and ${point.ride_requests} ride interests`}>
              <span className="activity-total">{total}</span>
              <div className="activity-bar-pair" aria-hidden="true">
                <span className="activity-bar hazards-bar" style={{ height: `${Math.max(point.hazards ? 3 : 0, point.hazards / maximum * 100)}%` }} />
                <span className="activity-bar rides-bar" style={{ height: `${Math.max(point.ride_requests ? 3 : 0, point.ride_requests / maximum * 100)}%` }} />
              </div>
              <span className="activity-month">{label}</span>
            </li>
          )
        })}
      </ol>
      <p className="privacy-note">These are saved-record counts, not measures of road safety, service quality, or community outcomes.</p>
    </div>
  )
}

function AnalyticsDashboard({ summary, error, onRetry }) {
  return (
    <section className="system-section" id="dashboard" aria-labelledby="dashboard-title">
      <SectionHeader kicker="MOBILITY EQUITY DASHBOARD · LOCAL DATABASE" title="See the reports, not a made-up score" description="These are counts of records saved in this installation, not measures of road safety or real-world impact." />
      {error && <p className="system-message error" role="alert"><AlertCircle size={16} />{error} <button type="button" className="inline-action" onClick={onRetry}>Retry</button></p>}
      {!summary ? <p className="empty-state">Waiting for the local data service…</p> : (
        <div className="system-card analytics-card">
          <div className="analytics-cards">
            <article><span>COMMUNITY REPORTS</span><strong>{summary.hazards.total}</strong><p>All saved road concerns</p></article>
            <article><span>UNVERIFIED REPORTS</span><strong>{summary.hazards.unverified}</strong><p>Not independently reviewed</p></article>
            <article><span>RIDE INTERESTS</span><strong>{summary.ride_requests_recorded}</strong><p>Recorded locally; no dispatch</p></article>
            <article><span>CONNECTED OPERATORS</span><strong>{summary.transport_providers_connected ? 'Yes' : 'None'}</strong><p>No live transport feeds</p></article>
          </div>
          <ActivityChart points={summary.monthly_activity} />
          <div className="analytics-detail">
            <h3>Report categories</h3>
            {Object.keys(summary.hazards.by_type).length ? (
              <ul>{Object.entries(summary.hazards.by_type).map(([type, count]) => <li key={type}><span>{type}</span><b>{count}</b></li>)}</ul>
            ) : <p className="empty-state">Category counts will appear when reports are recorded.</p>}
            <p className="privacy-note">{summary.data_notice}</p>
          </div>
          <div className="severity-legend"><span>Self-reported severity; not a verified engineering priority:</span>{[1, 2, 3, 4, 5].map((level) => <span key={level}><i className={`severity-mark severity-${level}`} />{severityLabels[level]} {summary.hazards.by_severity[String(level)] || 0}</span>)}</div>
        </div>
      )}
    </section>
  )
}

function SystemWorkspace() {
  const [health, setHealth] = useState(null)
  const [hazards, setHazards] = useState([])
  const [summary, setSummary] = useState(null)
  const [availability, setAvailability] = useState(null)
  const [rideRequests, setRideRequests] = useState([])
  const [guidance, setGuidance] = useState(null)
  const [paymentConfig, setPaymentConfig] = useState(null)
  const [fareEstimate, setFareEstimate] = useState(null)
  const [connectionError, setConnectionError] = useState('')
  const [dataError, setDataError] = useState('')
  const [loading, setLoading] = useState(true)
  const [deleteError, setDeleteError] = useState('')
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [mapSelection, setMapSelection] = useState(null)
  const [reportCoordinates, setReportCoordinates] = useState({ latitude: '', longitude: '' })
  const [reportSearch, setReportSearch] = useState('')
  const [reportType, setReportType] = useState('')
  const [minimumSeverity, setMinimumSeverity] = useState(0)
  const [reportSort, setReportSort] = useState('recent')
  const reportTypes = useMemo(
    () => [...new Set(hazards.map((hazard) => hazard.hazard_type))].sort(),
    [hazards],
  )
  const filteredHazards = useMemo(() => {
    const search = reportSearch.trim().toLocaleLowerCase()
    return hazards
      .filter((hazard) => {
        const searchableText = [
          hazard.hazard_type,
          hazard.description,
          hazard.location_name || '',
          hazard.affected_road_users,
        ].join(' ').toLocaleLowerCase()
        return (!search || searchableText.includes(search))
          && (!reportType || hazard.hazard_type === reportType)
          && hazard.severity >= minimumSeverity
      })
      .sort((left, right) => {
        if (reportSort === 'severity') {
          return right.severity - left.severity
            || new Date(right.created_at) - new Date(left.created_at)
        }
        const dateOrder = new Date(right.created_at) - new Date(left.created_at)
        return reportSort === 'oldest' ? -dateOrder : dateOrder
      })
  }, [hazards, minimumSeverity, reportSearch, reportSort, reportType])

  const applyWorkspaceData = useCallback((data) => {
    setHealth(data.health)
    setHazards(data.hazards)
    setSummary(data.summary)
    setAvailability(data.availability)
    setRideRequests(data.rideRequests)
    setGuidance(data.guidance)
    setPaymentConfig(data.paymentConfig)
    setConnectionError('')
    setDataError('')
  }, [])

  const handleWorkspaceError = useCallback((requestError) => {
    if (requestError instanceof ServiceUnavailableError) {
      setHealth(null)
      setConnectionError(requestError.message)
    } else {
      setDataError(requestError.message)
    }
  }, [])

  const refresh = useCallback(async () => {
    setLoading(true)
    setConnectionError('')
    setDataError('')
    try {
      applyWorkspaceData(await requestWorkspaceData())
    } catch (requestError) {
      handleWorkspaceError(requestError)
    } finally {
      setLoading(false)
    }
  }, [applyWorkspaceData, handleWorkspaceError])

  useEffect(() => {
    let active = true
    requestWorkspaceData()
      .then((data) => { if (active) applyWorkspaceData(data) })
      .catch((requestError) => { if (active) handleWorkspaceError(requestError) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [applyWorkspaceData, handleWorkspaceError])

  async function deleteHazard(id) {
    if (!window.confirm(`Permanently delete saved road report #${id}?`)) return
    setDeleteBusy(true)
    setDeleteError('')
    try {
      await apiRequest(`/hazards/${id}`, { method: 'DELETE' })
      await refresh()
    } catch (requestError) {
      setDeleteError(requestError.message)
    } finally {
      setDeleteBusy(false)
    }
  }

  async function deleteRideRequest(id) {
    if (!window.confirm(`Permanently delete saved ride request #${id}?`)) return
    setDeleteBusy(true)
    setDeleteError('')
    try {
      await apiRequest(`/rides/requests/${id}`, { method: 'DELETE' })
      await refresh()
    } catch (requestError) {
      setDeleteError(requestError.message)
    } finally {
      setDeleteBusy(false)
    }
  }

  function selectReportCoordinates(latitude, longitude) {
    const selectedLocation = { lat: latitude, lng: longitude }
    setReportCoordinates({
      latitude: latitude.toFixed(6),
      longitude: longitude.toFixed(6),
    })
    setMapSelection(selectedLocation)
  }

  function editReportCoordinate(field, value) {
    setReportCoordinates((current) => ({ ...current, [field]: value }))
    setMapSelection(null)
  }

  return (
    <div className="system-workspace" id="modules">
      <section className="system-overview" aria-labelledby="system-overview-title">
        <div className="workspace-heading">
          <div><p className="workspace-kicker">SAFEMOVE 360 · LOCAL SYSTEM</p><h2 id="system-overview-title">Your mobility desk.</h2></div>
          <div className={`connection-status ${health?.status === 'ok' ? 'connected' : 'disconnected'}`} role="status">
              <span />{loading ? 'Connecting…' : health?.status === 'ok' ? 'Database connected' : 'Service unavailable'}
          </div>
        </div>
        <p className="overview-copy">This SafeMove instance saves reports to a local SQLite database. It is designed for one trusted local operator, not public internet hosting.</p>
        {connectionError && <p className="system-message error" role="alert"><AlertCircle size={17} />{connectionError}<button type="button" className="inline-action" onClick={refresh}>Retry connection</button></p>}
        {dataError && <p className="system-message error" role="alert"><AlertCircle size={17} />The API is available, but not all sections loaded: {dataError}<button type="button" className="inline-action" onClick={refresh}>Retry data</button></p>}
        <div className="system-notice"><ShieldCheck size={18} /><p><strong>Local-only mode.</strong> Data stays on this computer. Anyone with access to this local app can see these records. There is no account system, external dispatch, or emergency service.</p></div>
        <LocalDataTools onRestored={refresh} />
      </section>

      <section className="system-section map-section-live" id="map-preview" aria-labelledby="map-title">
        <SectionHeader kicker="SAFEROAD INTELLIGENCE · COMMUNITY DATA" title="Map reported road concerns" description="Real OpenStreetMap tiles show road geography. Pins are reports saved in this database; each is unverified and not an official safety assessment." />
        <div className="map-live-layout">
          <div className="system-card map-card">
            <ReportsMap hazards={filteredHazards} selectedLocation={mapSelection} onChoose={(location) => selectReportCoordinates(location.lat, location.lng)} />
            <p className="map-privacy">Map imagery © OpenStreetMap contributors. Map tiles are loaded from OpenStreetMap; the provider receives normal connection data for tile requests. Browser location is not requested unless you choose it in the report form.</p>
            <div className="map-legend" aria-label="Map marker legend">
              <span><i className="severity-mark severity-1" /> Lower self-assessed severity (1–2)</span>
              <span><i className="severity-mark severity-3" /> Moderate (3)</span>
              <span><i className="severity-mark severity-5" /> Higher self-assessed severity (4–5)</span>
              <span className="legend-note">Pins represent unverified community reports.</span>
            </div>
            {deleteError && <p className="system-message error" role="alert"><AlertCircle size={16} />{deleteError}</p>}
            <div className="reports-list-heading"><h3>Saved reports <span className="count-badge">{filteredHazards.length}</span></h3><button type="button" className="text-action" onClick={refresh} disabled={loading}><RefreshCw size={14} /> Refresh</button></div>
            <div className="report-filters" aria-label="Filter saved reports">
              <label htmlFor="report-search">Search reports
                <input id="report-search" type="search" value={reportSearch} onChange={(event) => setReportSearch(event.target.value)} placeholder="Concern, place, or description" />
              </label>
              <label htmlFor="report-type-filter">Concern type
                <select id="report-type-filter" value={reportType} onChange={(event) => setReportType(event.target.value)}>
                  <option value="">All types</option>
                  {reportTypes.map((type) => <option value={type} key={type}>{type}</option>)}
                </select>
              </label>
              <label htmlFor="report-severity-filter">Minimum severity
                <select id="report-severity-filter" value={minimumSeverity} onChange={(event) => setMinimumSeverity(Number(event.target.value))}>
                  <option value={0}>Any severity</option>
                  {[1, 2, 3, 4, 5].map((level) => <option value={level} key={level}>{severityLabels[level]} and above</option>)}
                </select>
              </label>
              <label htmlFor="report-sort">Sort by
                <select id="report-sort" value={reportSort} onChange={(event) => setReportSort(event.target.value)}>
                  <option value="recent">Most recent</option>
                  <option value="severity">Highest severity</option>
                  <option value="oldest">Oldest</option>
                </select>
              </label>
            </div>
            <p className="visually-hidden" aria-live="polite">{filteredHazards.length} of {hazards.length} reports shown.</p>
            <HazardList hazards={filteredHazards} onDelete={deleteHazard} busy={deleteBusy} hasFilters={Boolean(reportSearch || reportType || minimumSeverity)} />
          </div>
          <HazardReportForm
            coordinates={reportCoordinates}
            onLocationSelected={(location) => setMapSelection(location)}
            onCoordinateChange={editReportCoordinate}
            onSaved={() => {
              setMapSelection(null)
              setReportCoordinates({ latitude: '', longitude: '' })
              refresh()
            }}
          />
        </div>
      </section>

      <JourneyCompareForm />
      <FareEstimator onEstimate={setFareEstimate} />
      <RideRequestForm
        requests={rideRequests}
        availability={availability}
        paymentConfig={paymentConfig}
        fareEstimate={fareEstimate}
        onCreated={refresh}
        onDelete={deleteRideRequest}
      />
      <SafetyGuidance guidance={guidance} />
      <AnalyticsDashboard summary={summary} error={dataError} onRetry={refresh} />
      <p className="workspace-updated">{health?.status === 'ok' ? 'Connected to the local API · ' : 'Waiting for the local API · '}{loading ? 'Refreshing records…' : 'Data refreshes when records are submitted or removed.'}</p>
    </div>
  )
}

export default SystemWorkspace
