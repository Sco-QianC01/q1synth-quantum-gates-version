import { useAppSelector, useAppDispatch} from '../../app/hooks';
import { Param, getDisabled, toggleSelectedParam, moveSelectedParams } from '../../synthesis/synthesisSlice';
import Slider from 'rc-slider';
import 'rc-slider/assets/index.css';
import { scaleParamValue } from '../../synthesis/mapping';

import styles from './SliderGroup.module.css';

interface sliderGroupProps {
    group: string
    label?: string
    params: Param[]
    invert?: boolean | undefined
    valuesI?: number
    onChange: (id: string, valueI: number, value: number) => void
}

export function SliderGroup({group, label, params, valuesI = 0, invert = false, onChange} : sliderGroupProps) {
    const dispatch = useAppDispatch();
    const disabled = useAppSelector(getDisabled)
    const isSelectable = ['xParams', 'yParams', 'zParams'].includes(group)

    return (
        <div className={styles.sliders}>
            { 
                label && <h2 
                    className={`
                        ${invert ? styles.textrightA : ''} 
                        ${styles.h2}
                    `}
                >{isSelectable ? <button type="button" onClick={() => dispatch(moveSelectedParams(group))}>{label}</button> : label}</h2>
            }
            
            {params.map(param => {
                const { type, values, selected, id } = param;
                return (
                <div key={id} className={styles.container}>
                    <div className={styles.caption}>
                        {isSelectable ? <button type="button" className={`${styles.label} ${selected ? styles.labelSelected : ''}`}
                            aria-pressed={!!selected} onClick={() => dispatch(toggleSelectedParam(id))}>{type}</button>
                            : <span className={styles.label}>{type}</span>}
                        <output>{scaleParamValue(param, values[valuesI])}</output>
                    </div>
                    <Slider
                        className={styles.slider}
                        min={0} 
                        max={1}
                        onChange={(value) => onChange(id, valuesI, value)}
                        step={0.0001}
                        disabled={disabled}
                        value={values[valuesI]}
                        ariaLabelForHandle={`${type} ${label || group} ${valuesI + 1}`}
                    />
                </div>
            ); })}
        </div> 
    )
}
