import { useEffect, useState } from 'react'
import { fetchApi } from '../../services/api'
import { getMatchLocation } from '../matches/matchLocation'
import { CARD_STYLES } from '../common/theme'

const EMPTY_FORM = {
  teamId: '',
  opponentId: '',
  venueId: '',
  matchday: '',
  matchDate: '',
  matchTime: '',
  homeScore: '',
  awayScore: '',
  status: 'SCHEDULED'
}

const INPUT_STYLES =
  'w-full rounded-2xl border border-slate-800 bg-slate-950 px-4 py-3.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-600'

function sortByName(first, second) {
  return first.name.localeCompare(second.name, 'es', { sensitivity: 'base' })
}

function normalizeCategoryText(value) {
  return (value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('es')
}

function opponentMatchesCategory(opponent, categoryName) {
  const opponentName = normalizeCategoryText(opponent.name)
  const category = normalizeCategoryText(categoryName)

  if (category.includes('infantil-cadete')) {
    return opponentName.includes('infantil-cadete') ||
      (opponentName.includes('infantil') && opponentName.includes('cadete'))
  }

  if (category.includes('senior femenino')) {
    return opponentName.includes('femenino')
  }

  if (category.includes('senior')) {
    return opponentName.includes('senior') && !opponentName.includes('femenino')
  }

  const categoryKey = ['prebenjamin', 'benjamin', 'alevin', 'infantil', 'cadete', 'juvenil']
    .find(key => category.includes(key))

  return categoryKey ? opponentName.includes(categoryKey) : true
}

export default function AdminMatchForm({ initialMatch, onMatchCreated, onMatchUpdated, onCancel }) {
  const [teams, setTeams] = useState([])
  const [opponents, setOpponents] = useState([])
  const [venues, setVenues] = useState([])
  const [formData, setFormData] = useState(EMPTY_FORM)
  const [venueSearch, setVenueSearch] = useState('')
  const [loadingOptions, setLoadingOptions] = useState(true)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  useEffect(() => {
    async function loadOptions() {
      try {
        const [teamsData, opponentsData, venuesData] = await Promise.all([fetchApi('/teams'), fetchApi('/opponents'), fetchApi('/venues')])

        const sortedTeams = [...teamsData].sort(sortByName)
        const sortedOpponents = [...opponentsData].sort(sortByName)
        const sortedVenues = [...venuesData].sort((first, second) => {
          const nameOrder = sortByName(first, second)
          return nameOrder || first.city.localeCompare(second.city, 'es', { sensitivity: 'base' })
        })

        setTeams(sortedTeams)
        setOpponents(sortedOpponents)
        setVenues(sortedVenues)

        const selectedVenueId = initialMatch?.venueId || sortedVenues.find(venue => venue.isHomeVenue)?.id || sortedVenues[0]?.id || ''
        setFormData({
          teamId: initialMatch?.teamId || sortedTeams[0]?.id || '',
          opponentId: initialMatch?.opponentId || sortedOpponents[0]?.id || '',
          venueId: selectedVenueId,
          matchday: initialMatch?.matchday ?? '',
          matchDate: initialMatch?.matchDate || '',
          matchTime: initialMatch?.matchTime?.slice(0, 5) || '',
          homeScore: initialMatch?.homeScore ?? '',
          awayScore: initialMatch?.awayScore ?? '',
          status: initialMatch?.status || 'SCHEDULED'
        })
        setVenueSearch('')
      } catch (err) {
        setError(err.message || 'No se pudieron cargar equipos, rivales e instalaciones.')
      } finally {
        setLoadingOptions(false)
      }
    }

    loadOptions()
  }, [initialMatch])

  const handleChange = event => {
    const { name, value } = event.target
    setFormData(current => ({ ...current, [name]: value }))
  }

  const selectedVenue = venues.find(venue => venue.id === formData.venueId)
  const teamCategoryId = initialMatch?.categoryId || teams.find(team => team.id === initialMatch?.teamId)?.category?.id
  const availableTeams = initialMatch && teamCategoryId
    ? teams.filter(team => team.category?.id === teamCategoryId)
    : teams
  const teamCategoryName = teams.find(team => team.category?.id === teamCategoryId)?.category?.name
  const categoryOpponents = initialMatch && teamCategoryName
    ? opponents.filter(opponent => opponentMatchesCategory(opponent, teamCategoryName))
    : opponents
  const availableOpponents = initialMatch && formData.opponentId && !categoryOpponents.some(opponent => opponent.id === formData.opponentId)
    ? [...categoryOpponents, opponents.find(opponent => opponent.id === formData.opponentId)].filter(Boolean)
    : categoryOpponents
  const normalizedVenueSearch = venueSearch.trim().toLocaleLowerCase('es')
  const filteredVenues = venues.filter(venue => {
    if (!normalizedVenueSearch) return false
    const searchableText = `${venue.name} ${venue.city} ${venue.address || ''}`.toLocaleLowerCase('es')
    return searchableText.includes(normalizedVenueSearch)
  })
  const matchLocation = getMatchLocation(selectedVenue)
  const venueIsUndetermined =
    selectedVenue?.name?.toLocaleLowerCase('es').includes('por determinar') ||
    selectedVenue?.city?.toLocaleLowerCase('es').includes('por determinar')

  const handleSubmit = async event => {
    event.preventDefault()
    setError('')
    setSuccess('')

    if (!formData.teamId || !formData.opponentId || !formData.venueId) {
      setError('Selecciona el equipo, el rival y la instalación.')
      return
    }

    const hasHomeScore = formData.homeScore !== ''
    const hasAwayScore = formData.awayScore !== ''
    if (hasHomeScore !== hasAwayScore) {
      setError('Introduce los goles de ambos equipos o deja ambos campos vacíos.')
      return
    }

    if (formData.status === 'COMPLETED' && !hasHomeScore) {
      setError('Para marcar el partido como finalizado, introduce el resultado completo.')
      return
    }

    if ((hasHomeScore || hasAwayScore) && matchLocation === 'UNKNOWN') {
      setError('Confirma primero la instalación para saber qué equipo jugó como local y asignar correctamente el marcador.')
      return
    }

    setLoading(true)

    const body = {
      teamId: formData.teamId,
      opponentId: formData.opponentId,
      venueId: formData.venueId,
      matchday: Number(formData.matchday),
      matchDate: formData.matchDate,
      matchTime: formData.matchTime ? `${formData.matchTime}:00` : null,
      homeScore: formData.homeScore === '' ? null : Number(formData.homeScore),
      awayScore: formData.awayScore === '' ? null : Number(formData.awayScore),
      status: formData.status
    }

    try {
      const savedMatch = await fetchApi(initialMatch ? `/matches/${initialMatch.id}` : '/matches', {
        method: initialMatch ? 'PUT' : 'POST',
        body: JSON.stringify(body)
      })

      if (initialMatch) {
        setSuccess('Partido actualizado correctamente.')
        onMatchUpdated?.(savedMatch)
      } else {
        setSuccess('Partido registrado correctamente.')
        onMatchCreated?.(savedMatch)
        setFormData(current => ({
          ...current,
          matchday: '',
          matchDate: '',
          matchTime: '',
          homeScore: '',
          awayScore: '',
          status: 'SCHEDULED'
        }))
      }
    } catch (err) {
      setError(err.message || 'No se pudo guardar el partido.')
    } finally {
      setLoading(false)
    }
  }

  const optionsReady = teams.length > 0 && opponents.length > 0 && venues.length > 0

  return (
    <section className={CARD_STYLES.panel}>
      <div className='border-b border-slate-800 pb-4'>
        <h3 className='text-lg font-black tracking-wide text-white'>{initialMatch ? 'Editar partido' : 'Añadir partido'}</h3>
        <p className='mt-1 text-xs text-slate-400'>Los cambios se guardarán en la base de datos.</p>
      </div>

      {loadingOptions && <p className='text-sm text-slate-400'>Cargando datos del partido...</p>}

      {error && <p className='rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300'>{error}</p>}

      {success && <p className='rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-300'>{success}</p>}

      {!loadingOptions && optionsReady && (
        <form
          onSubmit={handleSubmit}
          className='mt-4 space-y-4'
        >
          <div className='grid gap-4 sm:grid-cols-2'>
            <label className='space-y-1.5 text-xs font-bold text-slate-400'>
              Equipo del club
              <select
                name='teamId'
                value={formData.teamId}
                onChange={handleChange}
                className={INPUT_STYLES}
                required
              >
                {availableTeams.map(team => (
                  <option
                    key={team.id}
                    value={team.id}
                  >
                    {team.name}
                    {team.category?.name ? ` — ${team.category.name}` : ''}
                  </option>
                ))}
              </select>
              {initialMatch && teamCategoryId && (
                <span className='block text-xs font-normal text-slate-500'>
                  Mostrando solo equipos de {teams.find(team => team.category?.id === teamCategoryId)?.category?.name || 'la categoría del partido'}.
                </span>
              )}
            </label>

            <label className='space-y-1.5 text-xs font-bold text-slate-400'>
              Equipo rival
              <select
                name='opponentId'
                value={formData.opponentId}
                onChange={handleChange}
                className={INPUT_STYLES}
                required
              >
                {availableOpponents.map(opponent => (
                  <option
                    key={opponent.id}
                    value={opponent.id}
                  >
                    {opponent.name}
                  </option>
                ))}
              </select>
              {initialMatch && teamCategoryName && (
                <span className='block text-xs font-normal text-slate-500'>
                  Mostrando solo rivales de {teamCategoryName}.
                </span>
              )}
            </label>

            <label className='space-y-1.5 text-xs font-bold text-slate-400'>
              Instalación
              <input
                type='search'
                value={venueSearch}
                onChange={event => setVenueSearch(event.target.value)}
                className={INPUT_STYLES}
                placeholder='Escribe nombre o localidad...'
                aria-label='Buscar instalación'
              />
              {selectedVenue && (
                <span className='block rounded-xl border border-blue-500/30 bg-blue-500/10 px-3 py-2 text-xs font-semibold text-blue-200'>
                  Seleccionada: {selectedVenue.name} — {selectedVenue.city}
                </span>
              )}
              {venueSearch.trim() && (
                <div className='max-h-52 overflow-y-auto rounded-2xl border border-slate-800 bg-slate-950 p-1'>
                  {filteredVenues.length === 0 ? (
                    <p className='p-3 text-xs text-slate-500'>No hay instalaciones que coincidan.</p>
                  ) : filteredVenues.map(venue => (
                    <button
                      key={venue.id}
                      type='button'
                      onClick={() => {
                        setFormData(current => ({ ...current, venueId: venue.id }))
                        setVenueSearch('')
                      }}
                      className={`block w-full rounded-xl px-3 py-2 text-left text-xs transition hover:bg-blue-500/15 ${venue.id === formData.venueId ? 'bg-blue-500/20 text-blue-200' : 'text-slate-200'}`}
                    >
                      <span className='block font-bold'>{venue.name}</span>
                      <span className='block text-slate-400'>{venue.city}{venue.address ? ` · ${venue.address}` : ''}</span>
                    </button>
                  ))}
                </div>
              )}
              {!selectedVenue && <span className='block text-xs text-amber-300'>Selecciona una instalación escribiendo para buscar.</span>}
            </label>

            <label className='space-y-1.5 text-xs font-bold text-slate-400'>
              Jornada
              <input
                name='matchday'
                type='number'
                min='1'
                value={formData.matchday}
                onChange={handleChange}
                className={INPUT_STYLES}
                required
              />
            </label>

            <label className='space-y-1.5 text-xs font-bold text-slate-400'>
              Fecha
              <input
                name='matchDate'
                type='date'
                value={formData.matchDate}
                onChange={handleChange}
                className={INPUT_STYLES}
                required
              />
            </label>

            <label className='space-y-1.5 text-xs font-bold text-slate-400'>
              Hora
              <input
                name='matchTime'
                type='time'
                value={formData.matchTime}
                onChange={handleChange}
                className={INPUT_STYLES}
              />
            </label>

            <label className='space-y-1.5 text-xs font-bold text-slate-400'>
              Goles del equipo local
              <input
                name='homeScore'
                type='number'
                min='0'
                value={formData.homeScore}
                onChange={handleChange}
                className={INPUT_STYLES}
              />
            </label>

            <label className='space-y-1.5 text-xs font-bold text-slate-400'>
              Goles del equipo visitante
              <input
                name='awayScore'
                type='number'
                min='0'
                value={formData.awayScore}
                onChange={handleChange}
                className={INPUT_STYLES}
              />
            </label>

            <p className='text-xs leading-relaxed text-slate-500 sm:col-span-2'>
              El marcador siempre se guarda como local–visitante. {matchLocation === 'HOME' ? 'El equipo del club juega en casa.' : matchLocation === 'AWAY' ? 'El rival juega como local.' : 'La localía aún no se puede determinar.'}
              {venueIsUndetermined && ' La jornada indica que el Oropesa juega fuera, pero falta confirmar el campo y la localidad.'}
            </p>

            <label className='space-y-1.5 text-xs font-bold text-slate-400 sm:col-span-2'>
              Estado
              <select
                name='status'
                value={formData.status}
                onChange={handleChange}
                className={INPUT_STYLES}
                required
              >
                <option value='SCHEDULED'>Programado</option>
                <option value='COMPLETED'>Finalizado</option>
                <option value='SUSPENDED'>Suspendido</option>
                <option value='POSTPONED'>Aplazado</option>
              </select>
            </label>
          </div>

          <div className='flex flex-col gap-3 sm:flex-row'>
            <button
              type='submit'
              disabled={loading}
              className='flex-1 rounded-2xl bg-blue-600 py-3.5 text-sm font-bold text-white transition hover:bg-blue-500 disabled:opacity-50'
            >
              {loading ? 'Guardando...' : initialMatch ? 'Guardar cambios' : 'Guardar partido'}
            </button>

            {initialMatch && (
              <button
                type='button'
                onClick={onCancel}
                className='rounded-2xl border border-slate-700 px-6 py-3.5 text-sm font-bold text-slate-300 transition hover:bg-slate-800'
              >
                Cancelar
              </button>
            )}
          </div>
        </form>
      )}

      {!loadingOptions && !optionsReady && (
        <p className='mt-4 text-sm text-slate-400'>Para crear un partido, primero tiene que haber equipos, rivales e instalaciones registrados.</p>
      )}
    </section>
  )
}
