process.env.TZ = 'UTC'
const { dateCases } = await import('./date-cases.ts')
dateCases('UTC')
