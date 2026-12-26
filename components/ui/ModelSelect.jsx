import { AVAILABLE_MODELS } from '../../utils/models.js';
import Select from './Select.jsx';

// A menu of every registered model, best first within each provider. Models
// kept as substitutes are marked, so nobody picks one as a first choice.
// `emptyLabel` adds a leading "no model" option.
export default function ModelSelect({ emptyLabel, ...selectProps }) {
  return (
    <Select {...selectProps}>
      {emptyLabel && <option value="">{emptyLabel}</option>}
      {AVAILABLE_MODELS.map((model) => (
        <option key={model.id} value={model.id}>
          {model.name}
          {model.role === 'backup' ? ' (backup)' : ''}
        </option>
      ))}
    </Select>
  );
}
