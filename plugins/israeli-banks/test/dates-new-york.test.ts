process.env.TZ = 'America/New_York'
const { dateCases } = await import('./date-cases.ts')
dateCases('America/New_York')
