// Sample data for staging only. Names say "Sample" so nobody can mistake them for real partners.
import type { Db } from '../server/db.ts'
import { hashPassword } from '../server/util.ts'

export const STAGING_PASSWORD = 'staging-only-pass'
type Dish = [name: string, description: string, pesewas: number]
interface Kitchen { name: string; desc: string; cuisines: string[]; lat: number; lng: number; menu: [string, Dish[]][] }
const KITCHENS: Kitchen[] = [
  {
    name: 'Sample Jollof House', desc: 'Smoky party jollof from firewood pots.', cuisines: ['Jollof', 'Rice', 'Chicken'], lat: 6.6915, lng: -1.6210,
    menu: [
      ['Jollof', [['Party jollof with chicken', 'Smoky rice, fried chicken, shito and salad', 4500], ['Jollof with grilled tilapia', 'Whole tilapia, pepper and onions', 6500], ['Plain jollof', 'A full portion, no protein', 2500]]],
      ['Sides and drinks', [['Kelewele', 'Spiced ripe plantain', 1500], ['Sobolo', 'Chilled hibiscus with ginger', 1000]]],
    ],
  },
  {
    name: 'Sample Waakye Corner', desc: 'Waakye wrapped in leaf, from 7 in the morning.', cuisines: ['Waakye', 'Snacks'], lat: 6.6880, lng: -1.6280,
    menu: [['Waakye', [['Waakye special', 'Egg, wele, gari, spaghetti and shito', 3500], ['Waakye with fish', 'Fried red fish and stew', 4000], ['Small waakye', 'Rice, beans and shito', 1500]]]],
  },
  {
    name: 'Sample Fufu Palace', desc: 'Pounded to order, with light soup or abenkwan.', cuisines: ['Fufu', 'Banku', 'Grills'], lat: 6.6998, lng: -1.6165,
    menu: [
      ['Fufu', [['Fufu with goat light soup', 'Two balls, goat meat', 5500], ['Fufu with palm nut soup', 'Abenkwan with smoked fish', 5000]]],
      ['Banku', [['Banku with okro stew', 'Crab, wele and beef', 4800], ['Banku with grilled tilapia', 'Hot pepper and onions', 6000]]],
    ],
  },
  {
    name: 'Sample Grill Yard', desc: 'Charcoal chicken and chichinga after dark.', cuisines: ['Grills', 'Chicken', 'Burgers'], lat: 6.6846, lng: -1.6179,
    menu: [
      ['Grill', [['Half grilled chicken', 'With fries or yam chips', 7000], ['Chichinga, four sticks', 'Beef with suya spice', 3000], ['Flame burger', 'Beef, cheese and salad', 5500]]],
      ['Pizza', [['Pepperoni pizza', 'Medium, eight slices', 9000]]],
    ],
  },
]
export async function seed(db: Db) {
  const pw = await hashPassword(STAGING_PASSWORD)
  const user = async (email: string, name: string, i: number) => (await db.query(
    'insert into users(email,phone,full_name,password_hash,email_verified_at) values ($1,$2,$3,$4,now()) returning id', [email + '@staging.test', '+23320000000' + i, name, pw])).rows[0].id as string
  const cust = await user('customer', 'Sample Customer', 1), owner = await user('vendor', 'Sample Owner', 2), rider = await user('rider', 'Sample Rider', 3)
  const admin = await user('admin', 'Sample Admin', 4), fin = await user('finance', 'Sample Finance', 5)
  await db.query(`insert into user_roles(user_id,role) values ($1,'admin_super'),($2,'admin_finance')`, [admin, fin])
  const zone = (await db.query(`insert into zones(name,center_lat,center_lng,radius_m,base_fee,per_km_fee) values ('Central Kumasi (sample)',6.6920,-1.6220,5000,800,200) returning id`)).rows[0].id
  await db.query(`insert into addresses(user_id,label,line,landmark,digital_address,lat,lng) values ($1,'Home','12 Sample Street, Adum','Opposite the post office','AK-000-0000',6.6935,-1.6250)`, [cust])
  await db.query(`insert into riders(user_id,vehicle,plate,licence_no,id_no,zone_id,status) values ($1,'motorbike','SAMPLE-1','SAMPLE','SAMPLE',$2,'approved')`, [rider, zone])
  for (const k of KITCHENS) {
    const v = (await db.query(`insert into vendors(name,slug,description,phone,address,lat,lng,zone_id,cuisines,status,accepting,permit_no)
      values ($1,$2,$3,'+233200000002','Sample address, Kumasi',$4,$5,$6,$7,'approved',true,'SAMPLE') returning id`, [k.name, k.name.toLowerCase().replace(/ /g, '-'), k.desc, k.lat, k.lng, zone, k.cuisines])).rows[0].id
    await db.query(`insert into vendor_members values ($1,$2,'owner')`, [v, owner])
    for (let d = 0; d < 7; d++) await db.query('insert into vendor_hours values ($1,$2,0,1440)', [v, d])
    for (const [i, [cat, items]] of k.menu.entries()) {
      const c = (await db.query('insert into categories(vendor_id,name,sort) values ($1,$2,$3) returning id', [v, cat, i])).rows[0].id
      for (const [n, desc, p] of items) await db.query('insert into menu_items(vendor_id,category_id,name,description,price,stock) values ($1,$2,$3,$4,$5,$6)', [v, c, n, desc, p, n === 'Kelewele' ? 4 : null])
    }
  }
}
