import type { LIDMapping, SignalKeyStore, SignalRepositoryWithLIDStore } from '../Types'
import type { ILogger } from '../Utils/logger'
import { makeMutex } from '../Utils/make-mutex'
import { isHostedLidUser, isLidUser, jidDecode } from '../WABinary'

export function makeLIDSessionRefresher(
	keys: SignalKeyStore,
	repository: SignalRepositoryWithLIDStore,
	assertSessions: (jids: string[], force?: boolean) => Promise<boolean>,
	logger: ILogger
) {
	const mutex = makeMutex()
	return (mappings: LIDMapping[]) =>
		mutex.mutex(async () => {
			// USync can return either side of a mapping as the queried address.
			const pairs = mappings.map(({ lid, pn }) =>
				isLidUser(lid) || isHostedLidUser(lid) ? { lid, pn } : { lid: pn, pn: lid }
			)
			const users = pairs.map(pair => jidDecode(pair.pn)?.user).filter((user): user is string => !!user)
			const previous = await keys.get('lid-mapping', users)
			const changed = new Set<string>()
			const unchanged = new Set<string>()
			for (const pair of pairs) {
				const pn = jidDecode(pair.pn)
				const lid = jidDecode(pair.lid)
				if (!pn || !lid) continue
				const target = previous[pn.user] === lid.user ? unchanged : changed
				target.add(pair.lid)
			}

			await repository.lidMapping.storeLIDPNMappings(pairs)
			logger.debug({ changed: changed.size, unchanged: unchanged.size }, 'USync session initialization reasons')
			for (const [targets, force] of [
				[changed, true],
				[unchanged, false]
			] as const) {
				if (!targets.size) continue
				try {
					await assertSessions([...targets], force)
				} catch (err) {
					logger.warn({ err, count: targets.size, force }, 'failed to refresh sessions for LID mappings')
				}
			}
		})
}
