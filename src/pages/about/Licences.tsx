import { APP_NAME } from '../../config'
import styles from '../About.module.css'
import { LICENCES } from './licenceList'

const REPOSITORY = 'https://github.com/MoenAsher/SwapFile'

export function Licences() {
  return (
    <>
      <h2>Open-source licences</h2>
      <p>
        {APP_NAME}'s own code is under the MIT licence. The software it is built with keeps its own
        licences, and each name below links to its source.
      </p>
      {LICENCES.map(([group, items]) => (
        <section key={group} className={styles.group}>
          <h3>{group}</h3>
          <ul>
            {items.map(({ name, licence, source }) => (
              <li key={name}>
                <a href={source}>{name}</a>
                <span className={styles.note}>{licence}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <ul>
        <li>
          <a href={`${REPOSITORY}/blob/main/THIRD_PARTY_NOTICES.md`}>Full third-party notices</a>
        </li>
      </ul>
      <h2>Version</h2>
      <ul>
        <li>
          <a href={REPOSITORY}>
            {APP_NAME} {__APP_VERSION__} on GitHub
          </a>
        </li>
        <li>
          {__APP_COMMIT__ === 'unknown' ? (
            'Commit unknown'
          ) : (
            <a href={`${REPOSITORY}/commit/${__APP_COMMIT__}`}>Commit {__APP_COMMIT__}</a>
          )}
        </li>
      </ul>
    </>
  )
}
