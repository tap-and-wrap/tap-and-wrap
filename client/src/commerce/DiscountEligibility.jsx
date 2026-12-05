import { discountEligibility, discountFamilies } from '../../../shared/discount-eligibility.mjs';
import { ProductPicker, SelectField } from './AdminEditors.jsx';
import CategoryRestrictions from './CategoryRestrictions.jsx';

export default function DiscountEligibility({ value, onChange }) {
  const mode = discountEligibility(value);
  const families = value.itemFamilies || [];
  const products = value.productIds || [];
  return <section className="v11-discount-eligibility">
    <h3>Eligibility</h3>
    <SelectField label="Eligible items and services" name="eligibilityMode" value={mode}
      options={[{ value: 'all', label: 'All cart items' }, { value: 'restricted', label: 'Specific items and services' }]}
      onChange={eligibilityMode => onChange({ eligibilityMode })}/>
    {mode === 'restricted' && <>
      <p>Choose at least one family, product or category. When you choose both, an item must match a selected family and either a selected product or category.</p>
      <fieldset className="discount-family-options" data-validation-field="itemFamilies" tabIndex={-1}>
        <legend>Item and service families</legend>
        {Object.entries(discountFamilies).map(([family, label]) => <label key={family}>
          <input type="checkbox" checked={families.includes(family)}
            onChange={({ target }) => onChange({ itemFamilies: target.checked ? [...families, family] : families.filter(item => item !== family) })}/>
          {label}
        </label>)}
      </fieldset>
      <details><summary>Product restrictions (optional)</summary>
        <div data-validation-field="productIds" tabIndex={-1}>
          {products.map((id, index) => <div key={index}>
            <ProductPicker label="Eligible product" name={`productIds.${index}`} value={id}
              onChange={next => onChange({ productIds: products.map((product, position) => position === index ? next : product) })}/>
            <button type="button" className="commerce-link-button"
              onClick={() => onChange({ productIds: products.filter((_, position) => position !== index) })}>Remove product restriction</button>
          </div>)}
          <button type="button" className="button button-secondary" onClick={() => onChange({ productIds: [...products, ''] })}>Restrict to product</button>
        </div>
      </details>
      <details><summary>Category restrictions (optional)</summary>
        <CategoryRestrictions values={value.categoryIds || []} onChange={categoryIds => onChange({ categoryIds })}/>
      </details>
    </>}
  </section>;
}
