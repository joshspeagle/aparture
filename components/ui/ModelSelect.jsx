import { useAppStore } from '../../stores/appStore.js';
import { AVAILABLE_MODELS, getModel } from '../../utils/models.js';
import Select from './Select.jsx';

// A menu of every registered model, best first within each provider, and then the
// models named in .env.local. Models kept as substitutes are marked, so nobody
// picks one as a first choice. `emptyLabel` adds a leading "no model" option.
export default function ModelSelect({ emptyLabel, ...selectProps }) {
  const namedModels = useAppStore((s) => s.namedModels);
  // The chosen model stays on the menu after its name leaves .env.local.
  // Otherwise the menu would show another model than the one in use.
  const ids = new Set([...AVAILABLE_MODELS.map((m) => m.id), ...namedModels, selectProps.value]);
  return (
    <Select {...selectProps}>
      {emptyLabel && <option value="">{emptyLabel}</option>}
      {/* Such as one that has left the registry since it was chosen. */}
      {selectProps.value && !getModel(selectProps.value) && (
        <option value={selectProps.value}>{selectProps.value} (not available)</option>
      )}
      {[...ids]
        .map(getModel)
        .filter(Boolean)
        .map((model) => (
          <option key={model.id} value={model.id}>
            {model.name}
            {model.role === 'backup' ? ' (backup)' : ''}
          </option>
        ))}
    </Select>
  );
}
