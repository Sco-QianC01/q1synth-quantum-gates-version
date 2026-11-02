import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faCircleNotch } from '@fortawesome/free-solid-svg-icons'
import { getQasmResponses } from '../../qasm/qasmSlice'

import { useAppSelector } from '../../app/hooks';
import styles from './Loading.module.css'

export function Loading() {
    const qasmResponses = useAppSelector(getQasmResponses)

    return (
        <div className={styles.container} role="status" aria-label="测量进度">
            <div className={styles.overlay} />
            <FontAwesomeIcon icon={faCircleNotch} className={styles.spinner} />
            <ul className={styles.responses}>
                <li className={styles.response}>正在测量</li>
                {qasmResponses.map((response: string, i) => <li key={i} className={styles.response}>{response}</li>)}
            </ul>
            
        </div>
    )
}
